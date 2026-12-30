import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeHex, DEFAULT_ACCENT } from '#lib/theme.js';
import {
	LOADERS,
	type Loader,
	type ManualMod,
	type ModpackConfig,
	type ServerConfig,
	type ServerInstance
} from '#lib/types.js';
import { detectServerMetadata } from './detect.js';
import { INSTANCE_CONFIG_FILE, SERVERS_DIR } from './paths.js';

const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export class InstanceError extends Error {
	constructor(
		message: string,
		readonly status = 400
	) {
		super(message);
		this.name = 'InstanceError';
	}
}

export function isValidInstanceName(name: string): boolean {
	return NAME_RE.test(name);
}

export function instanceDir(name: string): string {
	if (!isValidInstanceName(name)) throw new InstanceError('Invalid server name');
	return path.join(SERVERS_DIR, name);
}

function clamp(n: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, Math.round(n)));
}

export function defaultConfig(name: string): ServerConfig {
	return {
		displayName: name,
		loader: 'vanilla',
		mcVersion: '',
		loaderVersion: '',
		port: 25565,
		minMemoryMb: 1024,
		maxMemoryMb: 4096,
		javaPath: '',
		extraJvmArgs: [],
		autoStart: false,
		restart: { onCrash: true, delaySeconds: 10, maxCrashes: 3, crashWindowMinutes: 10 },
		backups: { enabled: false, cron: '0 4 * * *', onStartup: false, onShutdown: true, retention: 7 },
		modpack: null,
		accent: DEFAULT_ACCENT,
		createdAt: new Date().toISOString()
	};
}

function normalizeModpack(raw: unknown): ModpackConfig | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	if (typeof r.modId !== 'number' || typeof r.fileId !== 'number') return null;
	const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
	const statuses = ['pending', 'downloading', 'ready', 'error'];
	const manual: ManualMod[] = Array.isArray(r.manual)
		? r.manual
				.filter(
					(entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object'
				)
				.filter(
					(entry) =>
						typeof entry.projectId === 'number' &&
						typeof entry.fileId === 'number' &&
						typeof entry.fileName === 'string'
				)
				.map((entry) => ({
					projectId: entry.projectId as number,
					fileId: entry.fileId as number,
					name: str(entry.name, `Project ${entry.projectId}`),
					fileName: path.basename(entry.fileName as string),
					url: str(entry.url, '')
				}))
		: [];
	return {
		modId: r.modId,
		fileId: r.fileId,
		name: str(r.name, ''),
		versionName: str(r.versionName, ''),
		fileName: str(r.fileName, ''),
		status: statuses.includes(r.status as string) ? (r.status as ModpackConfig['status']) : 'pending',
		error: typeof r.error === 'string' ? r.error : null,
		installedAt: typeof r.installedAt === 'string' ? r.installedAt : null,
		manual,
		uploaded: Array.isArray(r.uploaded)
			? r.uploaded.filter((name): name is string => typeof name === 'string')
			: [],
		mods: Array.isArray(r.mods)
			? r.mods.filter((name): name is string => typeof name === 'string')
			: [],
		serverPack: r.serverPack === true
	};
}

export function normalizeConfig(raw: unknown, name: string): ServerConfig {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const d = defaultConfig(name);
	const num = (v: unknown, fallback: number) =>
		typeof v === 'number' && Number.isFinite(v) ? v : fallback;
	const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
	const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
	const restart = (r.restart && typeof r.restart === 'object' ? r.restart : {}) as Record<string, unknown>;
	const backups = (r.backups && typeof r.backups === 'object' ? r.backups : {}) as Record<string, unknown>;
	const minMemoryMb = clamp(num(r.minMemoryMb, d.minMemoryMb), 128, 65536);
	const maxMemoryMb = Math.max(minMemoryMb, clamp(num(r.maxMemoryMb, d.maxMemoryMb), 128, 65536));

	return {
		displayName: str(r.displayName, d.displayName).trim() || d.displayName,
		loader: (LOADERS as readonly string[]).includes(r.loader as string) ? (r.loader as Loader) : d.loader,
		mcVersion: str(r.mcVersion, d.mcVersion).trim(),
		loaderVersion: str(r.loaderVersion, d.loaderVersion).trim(),
		port: clamp(num(r.port, d.port), 1, 65535),
		minMemoryMb,
		maxMemoryMb,
		javaPath: str(r.javaPath, d.javaPath).trim(),
		extraJvmArgs: Array.isArray(r.extraJvmArgs)
			? r.extraJvmArgs.filter((a): a is string => typeof a === 'string')
			: d.extraJvmArgs,
		autoStart: bool(r.autoStart, d.autoStart),
		restart: {
			onCrash: bool(restart.onCrash, d.restart.onCrash),
			delaySeconds: clamp(num(restart.delaySeconds, d.restart.delaySeconds), 0, 3600),
			maxCrashes: clamp(num(restart.maxCrashes, d.restart.maxCrashes), 0, 100),
			crashWindowMinutes: clamp(num(restart.crashWindowMinutes, d.restart.crashWindowMinutes), 1, 1440)
		},
		backups: {
			enabled: bool(backups.enabled, d.backups.enabled),
			cron: str(backups.cron, d.backups.cron).trim() || d.backups.cron,
			onStartup: bool(backups.onStartup, d.backups.onStartup),
			onShutdown: bool(backups.onShutdown, d.backups.onShutdown),
			retention: clamp(num(backups.retention, d.backups.retention), 1, 1000)
		},
		modpack: normalizeModpack(r.modpack),
		accent: normalizeHex(r.accent) ?? d.accent,
		createdAt: str(r.createdAt, d.createdAt)
	};
}

async function writeConfig(dir: string, config: ServerConfig): Promise<void> {
	const file = path.join(dir, INSTANCE_CONFIG_FILE);
	const tmp = `${file}.tmp`;
	await fs.writeFile(tmp, JSON.stringify(config, null, 2) + '\n');
	await fs.rename(tmp, file);
}

export async function readInstance(name: string): Promise<ServerInstance> {
	const file = path.join(instanceDir(name), INSTANCE_CONFIG_FILE);
	try {
		const raw = JSON.parse(await fs.readFile(file, 'utf8'));
		return { name, config: normalizeConfig(raw, name) };
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		if (code === 'ENOENT') throw new InstanceError(`Server "${name}" not found`, 404);
		if (err instanceof SyntaxError)
			throw new InstanceError(`Server "${name}" has an invalid ${INSTANCE_CONFIG_FILE}`, 500);
		throw err;
	}
}

/** Create panel.json for a server directory placed manually into the servers folder. */
async function importDetectedInstance(name: string): Promise<ServerInstance | null> {
	const dir = instanceDir(name);
	try {
		const detected = await detectServerMetadata(dir);
		if (!detected) return null;
		const config = normalizeConfig(
			{
				displayName: name,
				loader: detected.loader,
				mcVersion: detected.mcVersion,
				loaderVersion: detected.loaderVersion,
				...(detected.port !== null ? { port: detected.port } : {}),
				...(detected.minMemoryMb !== null ? { minMemoryMb: detected.minMemoryMb } : {}),
				...(detected.maxMemoryMb !== null ? { maxMemoryMb: detected.maxMemoryMb } : {}),
				createdAt: new Date().toISOString()
			},
			name
		);
		await writeConfig(dir, config);
		return { name, config };
	} catch {
		return null;
	}
}

export async function listInstances(): Promise<ServerInstance[]> {
	let entries;
	try {
		entries = await fs.readdir(SERVERS_DIR, { withFileTypes: true });
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw err;
	}
	const instances = await Promise.all(
		entries
			.filter((entry) => entry.isDirectory() && isValidInstanceName(entry.name))
			.map(async (entry) => {
				const configFile = path.join(SERVERS_DIR, entry.name, INSTANCE_CONFIG_FILE);
				try {
					await fs.access(configFile);
				} catch {
					return importDetectedInstance(entry.name);
				}
				try {
					return await readInstance(entry.name);
				} catch {
					return null;
				}
			})
	);
	return instances
		.filter((instance): instance is ServerInstance => instance !== null)
		.sort((a, b) => a.config.displayName.localeCompare(b.config.displayName));
}

export async function createInstance(
	input: { name: string } & Partial<ServerConfig>
): Promise<ServerInstance> {
	const dir = instanceDir(input.name);
	try {
		await fs.access(dir);
		throw new InstanceError(`Server "${input.name}" already exists`, 409);
	} catch (err) {
		if (err instanceof InstanceError) throw err;
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
	}
	await fs.mkdir(dir, { recursive: true });
	const config = normalizeConfig(
		{
			...input,
			displayName: input.displayName || input.name,
			createdAt: new Date().toISOString()
		},
		input.name
	);
	await writeConfig(dir, config);
	await fs.writeFile(path.join(dir, 'eula.txt'), 'eula=true\n');
	return { name: input.name, config };
}

export async function updateInstance(
	name: string,
	patch: Partial<ServerConfig>
): Promise<ServerInstance> {
	const current = await readInstance(name);
	const config = normalizeConfig(
		{
			...current.config,
			...patch,
			restart: { ...current.config.restart, ...(patch.restart ?? {}) },
			backups: { ...current.config.backups, ...(patch.backups ?? {}) }
		},
		name
	);
	await writeConfig(instanceDir(name), config);
	return { name, config };
}

export async function deleteInstance(name: string): Promise<void> {
	const dir = instanceDir(name);
	try {
		await fs.access(dir);
	} catch {
		throw new InstanceError(`Server "${name}" not found`, 404);
	}
	await fs.rm(dir, { recursive: true, force: true });
}
