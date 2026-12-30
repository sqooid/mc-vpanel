import fs from 'node:fs/promises';
import path from 'node:path';
import type { Loader } from '#lib/types.js';
import { readProperties } from './properties.js';

export interface DetectedServer {
	loader: Loader;
	mcVersion: string;
	loaderVersion: string;
	port: number | null;
	minMemoryMb: number | null;
	maxMemoryMb: number | null;
	/** Confidence signal from the files found (for logging/debugging). */
	source: string;
}

const SERVER_SIGNALS = [
	'server.properties',
	'eula.txt',
	'server.jar',
	'fabric-server-launch.jar',
	'run.sh',
	'libraries',
	'mods',
	'world',
	'logs'
];

function parseMemoryArgs(text: string): { min: number | null; max: number | null } {
	const toMb = (value: string, unit: string) => {
		const n = Number(value);
		if (!Number.isFinite(n) || n <= 0) return null;
		return Math.round(unit.toLowerCase() === 'g' ? n * 1024 : n);
	};
	const minMatch = /-Xms(\d+)([mMgG])\b/.exec(text);
	const maxMatch = /-Xmx(\d+)([mMgG])\b/.exec(text);
	return {
		min: minMatch ? toMb(minMatch[1], minMatch[2]) : null,
		max: maxMatch ? toMb(maxMatch[1], maxMatch[2]) : null
	};
}

/** Map a NeoForge version (e.g. 21.1.90) to its Minecraft version when no log is available. */
function mcFromNeoForgeVersion(version: string): string {
	const match = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(version);
	if (!match) return '';
	const major = Number(match[1]);
	const minor = Number(match[2]);
	if (major <= 21) return minor === 0 ? `1.${major}` : `1.${major}.${minor}`;
	return minor === 0 ? `${major}` : `${major}.${minor}`;
}

async function readText(file: string, maxBytes = 2_000_000): Promise<string> {
	try {
		const handle = await fs.open(file, 'r');
		try {
			const stat = await handle.stat();
			const length = Math.min(stat.size, maxBytes);
			const buffer = Buffer.alloc(length);
			await handle.read(buffer, 0, length, 0);
			return buffer.toString('utf8');
		} finally {
			await handle.close();
		}
	} catch {
		return '';
	}
}

async function listDir(dir: string): Promise<string[]> {
	try {
		return await fs.readdir(dir);
	} catch {
		return [];
	}
}

/**
 * Best-effort metadata detection for a server directory that has no panel.json
 * (e.g. a server placed into the servers directory manually).
 * Returns null when the directory does not look like a Minecraft server.
 */
export async function detectServerMetadata(dir: string): Promise<DetectedServer | null> {
	const entries = await listDir(dir);
	if (entries.length === 0) return null;
	const entrySet = new Set(entries);
	const signals = SERVER_SIGNALS.filter((name) => entrySet.has(name));
	if (signals.length === 0) return null;

	let loader: Loader = 'vanilla';
	let loaderVersion = '';
	let mcVersion = '';

	// Forge / NeoForge launch libraries.
	const forgeRoot = path.join(dir, 'libraries/net/minecraftforge/forge');
	const forgeEntries = await listDir(forgeRoot);
	const forgeDir =
		forgeEntries.find((entry) => /^\d[\w.-]*-[\w.-]+$/.test(entry)) ?? null;
	if (forgeDir) {
		const match = /^(\d[\w.-]*)-([\w.-]+)$/.exec(forgeDir);
		loader = 'forge';
		mcVersion = match?.[1] ?? '';
		loaderVersion = match?.[2] ?? '';
	}

	const neoRoot = path.join(dir, 'libraries/net/neoforged/neoforge');
	const neoEntries = await listDir(neoRoot);
	const neoDir = neoEntries.find((entry) => /^[\w.-]+$/.test(entry)) ?? null;
	if (neoDir) {
		loader = 'neoforge';
		loaderVersion = neoDir;
		mcVersion = mcFromNeoForgeVersion(neoDir);
	}

	const fabricRoot = path.join(dir, 'libraries/net/fabricmc/fabric-loader');
	const fabricEntries = await listDir(fabricRoot);
	const fabricDir = fabricEntries.find((entry) => /^[\w.+-]+$/.test(entry)) ?? null;
	if (fabricDir) {
		loader = 'fabric';
		loaderVersion = fabricDir;
	}
	if (!fabricDir && entrySet.has('fabric-server-launch.jar')) {
		loader = 'fabric';
	}

	// Bundled installer names (forge-1.20.1-47.4.0-installer.jar / forge-...-installer.jar).
	for (const entry of entries) {
		const forgeInstaller = /^forge-(.+?)-(.+?)-installer\.jar$/i.exec(entry);
		if (forgeInstaller) {
			loader = 'forge';
			mcVersion = forgeInstaller[1];
			loaderVersion = forgeInstaller[2];
			break;
		}
		const neoInstaller = /^neoforge-(.+?)-installer\.jar$/i.exec(entry);
		if (neoInstaller) {
			loader = 'neoforge';
			loaderVersion = neoInstaller[1];
			mcVersion ||= mcFromNeoForgeVersion(neoInstaller[1]);
		}
	}

	// CurseForge manifest placed in the directory (if any) as a metadata fallback.
	const manifestText = await readText(path.join(dir, 'manifest.json'), 200_000);
	if (manifestText) {
		try {
			const manifest = JSON.parse(manifestText) as {
				minecraft?: { version?: string; modLoaders?: { id?: string; primary?: boolean }[] };
			};
			const primary =
				manifest.minecraft?.modLoaders?.find((item) => item.primary) ??
				manifest.minecraft?.modLoaders?.[0];
			if (primary?.id) {
				const parsed = /^(neoforge|forge|fabric)-(.+)$/i.exec(primary.id.trim());
				if (parsed) {
					const name = parsed[1].toLowerCase();
					if (name === 'forge' || name === 'neoforge' || name === 'fabric') {
						loader = name;
						loaderVersion = parsed[2];
					}
				}
			}
			if (manifest.minecraft?.version) mcVersion = manifest.minecraft.version;
		} catch {
			// not a valid manifest
		}
	}

	// Logs are the most reliable source across loaders.
	const logText = await readText(path.join(dir, 'logs/latest.log'));
	if (logText) {
		const mcLog =
			/Starting minecraft server version ([\w.-]+)/.exec(logText)?.[1] ??
			/--fml\.mcVersion,?\s*([\w.-]+)/.exec(logText)?.[1] ??
			/Loading Minecraft ([\w.-]+) with Fabric/.exec(logText)?.[1] ??
			null;
		if (mcLog) mcVersion = mcLog;

		const fabricLog = /Fabric Loader ([\w.+-]+)/.exec(logText)?.[1];
		const neoLog =
			/--fml\.neoForgeVersion,?\s*([\w.-]+)/.exec(logText)?.[1] ??
			/NeoForge version:? ([\w.-]+)/i.exec(logText)?.[1];
		const forgeLog =
			/--fml\.forgeVersion,?\s*([\w.-]+)/.exec(logText)?.[1] ??
			/Forge mod loading, version ([\w.-]+)/.exec(logText)?.[1];
		if (fabricLog) {
			loader = 'fabric';
			loaderVersion = fabricLog;
		} else if (neoLog) {
			loader = 'neoforge';
			loaderVersion = neoLog;
		} else if (forgeLog) {
			loader = 'forge';
			loaderVersion = forgeLog;
		}
	}

	if (!mcVersion) mcVersion = '';
	if (loaderVersion && loader === 'vanilla') loaderVersion = '';

	// Port from server.properties.
	let port: number | null = null;
	if (entrySet.has('server.properties')) {
		const props = await readProperties(dir);
		const parsedPort = Number(props['server-port']);
		if (Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) port = parsedPort;
	}

	// Memory from user_jvm_args.txt / run.sh / settings.sh.
	let memory = { min: null as number | null, max: null as number | null };
	for (const candidate of ['user_jvm_args.txt', 'run.sh', 'settings.sh']) {
		if (!entrySet.has(candidate)) continue;
		const parsed = parseMemoryArgs(await readText(path.join(dir, candidate), 100_000));
		memory = {
			min: parsed.min ?? memory.min,
			max: parsed.max ?? memory.max
		};
	}
	if (memory.min !== null && memory.max !== null && memory.max < memory.min) {
		memory.max = memory.min;
	}

	return {
		loader,
		mcVersion,
		loaderVersion,
		port,
		minMemoryMb: memory.min,
		maxMemoryMb: memory.max,
		source: signals.join(',')
	};
}
