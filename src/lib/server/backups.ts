import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Cron } from 'croner';
import type { BackupInfo, ServerConfig } from '#lib/types.js';
import { instanceDir, listInstances, readInstance } from './instances.js';

// Heavy, re-downloadable or log directories are skipped; worlds, mods and configs are kept.
const EXCLUDES = [
	'backups',
	'logs',
	'cache',
	'libraries',
	'versions',
	'.fabric',
	'.mixin.out',
	'crash-reports'
];

const BACKUP_FILE_RE = /^[a-zA-Z0-9._-]+\.tar\.gz$/;

function backupsDirOf(name: string): string {
	return path.join(instanceDir(name), 'backups');
}

function timestamp(): string {
	return new Date()
		.toISOString()
		.replace(/\.\d+Z$/, '')
		.replace(/[-:]/g, '')
		.replace('T', '-');
}

function runTar(dir: string, dest: string): Promise<void> {
	const args = ['-czf', dest];
	for (const excluded of EXCLUDES) args.push('--exclude', `./${excluded}`, '--exclude', excluded);
	args.push('-C', dir, '.');
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	const child = spawn('tar', args);
	let stderr = '';
	child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
	child.on('error', reject);
	child.on('exit', (code) =>
		code === 0
			? resolve()
			: reject(new Error(`tar exited with code ${code}: ${stderr.trim().slice(-500)}`))
	);
	return promise;
}

async function pruneBackups(dir: string, retain: number): Promise<void> {
	const entries = await listBackupFiles(dir);
	for (const entry of entries.slice(Math.max(retain, 1))) {
		await fs.rm(path.join(dir, entry.file), { force: true });
	}
}

async function listBackupFiles(dir: string): Promise<BackupInfo[]> {
	let names: string[];
	try {
		names = await fs.readdir(dir);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw err;
	}
	const infos: BackupInfo[] = [];
	for (const file of names) {
		if (!file.endsWith('.tar.gz')) continue;
		try {
			const stat = await fs.stat(path.join(dir, file));
			if (!stat.isFile()) continue;
			infos.push({
				file,
				size: stat.size,
				mtimeMs: stat.mtimeMs,
				createdAt: new Date(stat.mtimeMs).toISOString()
			});
		} catch {
			// removed while scanning
		}
	}
	return infos.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export async function listBackups(name: string): Promise<BackupInfo[]> {
	return listBackupFiles(backupsDirOf(name));
}

export async function createBackup(
	name: string,
	reason: string,
	log?: (line: string) => void
): Promise<BackupInfo> {
	const dir = instanceDir(name);
	const backupsDir = backupsDirOf(name);
	await fs.mkdir(backupsDir, { recursive: true });
	const file = `${name}-${timestamp()}.tar.gz`;
	const dest = path.join(backupsDir, file);
	log?.(`Creating backup ${file} (${reason})…`);
	await runTar(dir, dest);
	const stat = await fs.stat(dest);
	log?.(`Backup created: ${file} (${(stat.size / 1048576).toFixed(1)} MB)`);
	try {
		const { config } = await readInstance(name);
		await pruneBackups(backupsDir, config.backups.retention);
	} catch {
		// instance config unreadable; keep backup anyway
	}
	return { file, size: stat.size, mtimeMs: stat.mtimeMs, createdAt: new Date(stat.mtimeMs).toISOString() };
}

export async function deleteBackup(name: string, file: string): Promise<void> {
	if (!BACKUP_FILE_RE.test(file)) throw new Error('Invalid backup file name');
	const target = path.join(backupsDirOf(name), file);
	await fs.rm(target, { force: false });
}

export async function backupFilePath(name: string, file: string): Promise<string> {
	if (!BACKUP_FILE_RE.test(file)) throw new Error('Invalid backup file name');
	const target = path.join(backupsDirOf(name), file);
	const stat = await fs.stat(target);
	if (!stat.isFile()) throw new Error('Backup not found');
	return target;
}

export function isValidCron(expression: string): boolean {
	try {
		const job = new Cron(expression);
		job.stop();
		return true;
	} catch {
		return false;
	}
}

interface ScheduledBackup {
	expression: string;
	job: Cron;
}

const store = globalThis as unknown as {
	__mcPanelBackupJobs?: Map<string, ScheduledBackup>;
	__mcPanelBackupSyncStarted?: boolean;
};
const jobs = (store.__mcPanelBackupJobs ??= new Map<string, ScheduledBackup>());

/** Reconcile running cron jobs with each instance's backup settings. */
export async function syncBackupScheduler(): Promise<void> {
	const instances = await listInstances();
	const seen = new Set<string>();
	for (const { name, config } of instances) {
		seen.add(name);
		const existing = jobs.get(name);
		if (!config.backups.enabled) {
			existing?.job.stop();
			jobs.delete(name);
			continue;
		}
		const expression = config.backups.cron.trim();
		if (!expression) continue;
		if (existing && existing.expression === expression) continue;
		existing?.job.stop();
		jobs.delete(name);
		if (!isValidCron(expression)) {
			console.error(`[backups] invalid cron expression for ${name}: ${expression}`);
			continue;
		}
		try {
			const job = new Cron(expression, { protect: true }, () => {
				void createBackup(name, 'cron').catch((err) =>
					console.error(`[backups] scheduled backup failed for ${name}:`, err)
				);
			});
			jobs.set(name, { expression, job });
		} catch (err) {
			console.error(`[backups] failed to schedule backups for ${name}:`, err);
		}
	}
	for (const [name, scheduled] of jobs) {
		if (!seen.has(name)) {
			scheduled.job.stop();
			jobs.delete(name);
		}
	}
}

export async function maybeStartupBackup(
	name: string,
	config: ServerConfig,
	log: (line: string) => void
): Promise<void> {
	if (!config.backups.enabled || !config.backups.onStartup) return;
	try {
		await createBackup(name, 'startup', log);
	} catch (err) {
		log(`Startup backup failed: ${err instanceof Error ? err.message : String(err)}`);
	}
}

export async function maybeShutdownBackup(
	name: string,
	config: ServerConfig,
	log: (line: string) => void
): Promise<void> {
	if (!config.backups.enabled || !config.backups.onShutdown) return;
	try {
		await createBackup(name, 'shutdown', log);
	} catch (err) {
		log(`Shutdown backup failed: ${err instanceof Error ? err.message : String(err)}`);
	}
}

if (!store.__mcPanelBackupSyncStarted) {
	store.__mcPanelBackupSyncStarted = true;
	setTimeout(() => void syncBackupScheduler(), 1500);
}
