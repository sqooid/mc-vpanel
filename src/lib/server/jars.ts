import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { ServerConfig } from '#lib/types.js';
import { instanceDir } from './instances.js';
import { JAVA_BIN } from './paths.js';

export interface LaunchSpec {
	executable: string;
	args: string[];
}

type LogFn = (line: string) => void;

async function exists(target: string): Promise<boolean> {
	try {
		await fs.access(target);
		return true;
	} catch {
		return false;
	}
}

async function download(url: string, dest: string, log: LogFn, label: string): Promise<void> {
	log(`Downloading ${label}…`);
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok || !res.body) {
		throw new Error(`Download failed (HTTP ${res.status}) for ${url}`);
	}
	const tmp = `${dest}.part`;
	await fs.mkdir(path.dirname(dest), { recursive: true });
	await pipeline(Readable.fromWeb(res.body as WebReadableStream), createWriteStream(tmp));
	await fs.rename(tmp, dest);
	log(`Downloaded ${label}`);
}

function runInstaller(
	java: string,
	dir: string,
	installer: string,
	args: string[],
	log: LogFn
): Promise<void> {
	log('Running server installer (this can take a few minutes)…');
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	const child = spawn(java, ['-jar', installer, ...args], { cwd: dir });
	const relay = (chunk: Buffer) => {
		for (const line of chunk.toString('utf8').split(/\r?\n/)) {
			if (line.trim()) log(line);
		}
	};
	child.stdout.on('data', relay);
	child.stderr.on('data', relay);
	child.on('error', reject);
	child.on('exit', (code) =>
		code === 0 ? resolve() : reject(new Error(`Installer exited with code ${code}`))
	);
	return promise;
}

/** Run a server installer jar (bundled by modpacks such as CurseForge server packs) with `--installServer`. */
export function runServerInstaller(
	java: string,
	dir: string,
	installerJar: string,
	log: LogFn
): Promise<void> {
	return runInstaller(java, dir, installerJar, ['--installServer'], log);
}

/** Look for `libraries/<group>/<artifact>/<version>/unix_args.txt` and return an `@file` arg. */
async function findArgFile(dir: string, artifactDir: string): Promise<string | null> {
	let entries;
	try {
		entries = await fs.readdir(path.join(dir, artifactDir), { withFileTypes: true });
	} catch {
		return null;
	}
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const file = path.join(dir, artifactDir, entry.name, 'unix_args.txt');
		if (await exists(file)) return `@${path.relative(dir, file)}`;
	}
	return null;
}

async function findLegacyJar(dir: string, prefix: string): Promise<string | null> {
	try {
		const entries = await fs.readdir(dir);
		return entries.find((name) => name.startsWith(prefix) && name.endsWith('.jar')) ?? null;
	} catch {
		return null;
	}
}

async function forgeStyleSpec(
	java: string,
	dir: string,
	config: ServerConfig,
	argFile: string | null,
	legacyJar: string | null,
	hasRunScript: boolean
): Promise<LaunchSpec> {
	if (argFile) return { executable: java, args: [argFile, 'nogui'] };
	if (legacyJar) return { executable: java, args: ['-jar', legacyJar, 'nogui'] };
	if (hasRunScript) {
		// run.sh (via run.bat equivalent) reads user_jvm_args.txt; keep memory settings in sync.
		const lines = [`-Xms${config.minMemoryMb}M`, `-Xmx${config.maxMemoryMb}M`, ...config.extraJvmArgs];
		await fs.writeFile(path.join(dir, 'user_jvm_args.txt'), lines.join('\n') + '\n');
		return { executable: 'bash', args: ['run.sh', 'nogui'] };
	}
	throw new Error('Installer finished but no launch arguments were found');
}

export async function ensureLaunchSpec(
	name: string,
	config: ServerConfig,
	log: LogFn
): Promise<LaunchSpec> {
	const dir = instanceDir(name);
	const java = config.javaPath || JAVA_BIN || 'java';
	const { loader, mcVersion: mc, loaderVersion: lv } = config;
	if (!mc) throw new Error('Minecraft version is not set');

	if (loader === 'vanilla') {
		const jar = path.join(dir, 'server.jar');
		if (!(await exists(jar))) {
			const manifestRes = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
			if (!manifestRes.ok) throw new Error('Could not fetch Minecraft version manifest');
			const manifest = (await manifestRes.json()) as {
				versions?: { id: string; url: string }[];
			};
			const entry = manifest.versions?.find((v) => v.id === mc);
			if (!entry) throw new Error(`Minecraft version "${mc}" not found`);
			const metaRes = await fetch(entry.url);
			const meta = (await metaRes.json()) as { downloads?: { server?: { url?: string } } };
			const url = meta.downloads?.server?.url;
			if (!url) throw new Error(`No server download for Minecraft ${mc}`);
			await download(url, jar, log, `vanilla server jar ${mc}`);
		}
		return { executable: java, args: ['-jar', 'server.jar', 'nogui'] };
	}

	if (loader === 'fabric') {
		if (!lv) throw new Error('Fabric loader version is not set');
		const jar = path.join(dir, 'fabric-server-launch.jar');
		if (!(await exists(jar))) {
			const installerMeta = await fetch('https://meta.fabricmc.net/v2/versions/installer');
			if (!installerMeta.ok) throw new Error('Could not fetch Fabric installer metadata');
			const installers = (await installerMeta.json()) as { url: string; version: string; stable?: boolean }[];
			const installerInfo = installers.find((entry) => entry.stable) ?? installers[0];
			if (!installerInfo) throw new Error('No Fabric installer available');
			const installer = path.join(dir, 'fabric-installer.jar');
			await download(installerInfo.url, installer, log, `Fabric installer ${installerInfo.version}`);
			await runInstaller(
				java,
				dir,
				installer,
				['server', '-mcversion', mc, '-loader', lv, '-downloadMinecraft', '-dir', dir],
				log
			);
			await fs.rm(installer, { force: true });
			if (!(await exists(jar))) throw new Error('Fabric installer finished but fabric-server-launch.jar is missing');
		}
		return { executable: java, args: ['-jar', 'fabric-server-launch.jar', 'nogui'] };
	}

	if (loader === 'forge') {
		if (!lv) throw new Error('Forge version is not set');
		const artifactDir = 'libraries/net/minecraftforge/forge';
		let argFile = await findArgFile(dir, artifactDir);
		let legacyJar = await findLegacyJar(dir, `forge-${mc}-${lv}`);
		let hasRun = await exists(path.join(dir, 'run.sh'));
		if (!argFile && !legacyJar) {
			const version = `${mc}-${lv}`;
			const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${encodeURIComponent(version)}/forge-${version}-installer.jar`;
			const installer = path.join(dir, 'installer.jar');
			await download(url, installer, log, `Forge ${version} installer`);
			await runInstaller(java, dir, installer, ['--installServer'], log);
			await fs.rm(installer, { force: true });
			await fs.rm(`${installer}.log`, { force: true });
			argFile = await findArgFile(dir, artifactDir);
			legacyJar = await findLegacyJar(dir, `forge-${mc}-${lv}`);
			hasRun = await exists(path.join(dir, 'run.sh'));
		}
		return forgeStyleSpec(java, dir, config, argFile, legacyJar, hasRun);
	}

	if (loader === 'neoforge') {
		if (!lv) throw new Error('NeoForge version is not set');
		const artifactDir = 'libraries/net/neoforged/neoforge';
		let argFile = await findArgFile(dir, artifactDir);
		let hasRun = await exists(path.join(dir, 'run.sh'));
		if (!argFile) {
			const url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${encodeURIComponent(lv)}/neoforge-${lv}-installer.jar`;
			const installer = path.join(dir, 'installer.jar');
			await download(url, installer, log, `NeoForge ${lv} installer`);
			await runInstaller(java, dir, installer, ['--installServer'], log);
			await fs.rm(installer, { force: true });
			await fs.rm(`${installer}.log`, { force: true });
			argFile = await findArgFile(dir, artifactDir);
			hasRun = await exists(path.join(dir, 'run.sh'));
		}
		return forgeStyleSpec(java, dir, config, argFile, null, hasRun);
	}

	throw new Error(`Unsupported loader "${loader}"`);
}
