import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
	LogLine,
	LogSource,
	RuntimeSnapshot,
	RuntimeState,
	ServerConfig
} from '#lib/types.js';
import { maybeShutdownBackup, maybeStartupBackup } from './backups.js';
import { instanceDir, listInstances, readInstance } from './instances.js';
import { ensureLaunchSpec } from './jars.js';
import { JAVA_BIN } from './paths.js';
import { updateProperties } from './properties.js';

const LOG_LIMIT = 2000;
const PID_FILE = '.panel.pid';

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

async function pidOwnedByInstance(pid: number, dir: string): Promise<boolean> {
	if (!isAlive(pid)) return false;
	try {
		const cwd = await fs.readlink(`/proc/${pid}/cwd`);
		return cwd === dir;
	} catch {
		return false;
	}
}

async function killOrphanPid(pid: number): Promise<void> {
	try {
		process.kill(pid, 'SIGTERM');
	} catch {
		return;
	}
	for (let attempt = 0; attempt < 50; attempt++) {
		if (!isAlive(pid)) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	try {
		process.kill(pid, 'SIGKILL');
	} catch {
		// already gone
	}
}

async function clearPidFile(dir: string): Promise<void> {
	await fs.rm(path.join(dir, PID_FILE), { force: true }).catch(() => {});
}

/** Stop servers left running by a previous panel process (pid file + matching /proc cwd). */
async function sweepOrphans(): Promise<void> {
	let instances;
	try {
		instances = await listInstances();
	} catch {
		return;
	}
	for (const { name } of instances) {
		const dir = instanceDir(name);
		const pidFile = path.join(dir, PID_FILE);
		let raw: string;
		try {
			raw = await fs.readFile(pidFile, 'utf8');
		} catch {
			continue;
		}
		const pid = Number(raw.trim());
		if (Number.isInteger(pid) && pid > 0 && (await pidOwnedByInstance(pid, dir))) {
			await killOrphanPid(pid);
		}
		await clearPidFile(dir);
	}
}

type LogListener = (line: LogLine) => void;
type StateListener = (state: RuntimeState) => void;

interface Runtime {
	name: string;
	status: RuntimeState['status'];
	process: ChildProcess | null;
	pid: number | null;
	startedAt: string | null;
	exitCode: number | null;
	logs: LogLine[];
	nextSeq: number;
	partial: Map<'stdout' | 'stderr', string>;
	crashTimes: number[];
	restartTimer: NodeJS.Timeout | null;
	restartAt: number | null;
	restartCount: number;
	stopping: boolean;
	/** Epoch ms when the process was spawned, while waiting for the "Done" line. */
	launchAt: number | null;
	/** Epoch ms when a stop/kill was requested, until the process exits. */
	stopStartedAt: number | null;
	stoppedAt: string | null;
	startupMs: number | null;
	stopMs: number | null;
	startupFailure: RuntimeState['startupFailure'];
	cpuSample: { ticks: number; at: number } | null;
	logListeners: Set<LogListener>;
	stateListeners: Set<StateListener>;
}

// Survive dev HMR: spawned children and their log buffers must persist across module reloads.
const store = globalThis as unknown as {
	__mcPanelRuntimes?: Map<string, Runtime>;
	__mcPanelAutostarted?: boolean;
};
const runtimes = (store.__mcPanelRuntimes ??= new Map<string, Runtime>());

function runtimeFor(name: string): Runtime {
	let rt = runtimes.get(name);
	if (!rt) {
		rt = {
			name,
			status: 'stopped',
			process: null,
			pid: null,
			startedAt: null,
			exitCode: null,
			logs: [],
			nextSeq: 1,
			partial: new Map(),
			crashTimes: [],
			restartTimer: null,
			restartAt: null,
			restartCount: 0,
			stopping: false,
			launchAt: null,
			stopStartedAt: null,
			stoppedAt: null,
			startupMs: null,
			stopMs: null,
			startupFailure: null,
			cpuSample: null,
			logListeners: new Set(),
			stateListeners: new Set()
		};
		runtimes.set(name, rt);
	}
	return rt;
}

function appendLog(rt: Runtime, line: string, source: LogSource): void {
	const entry: LogLine = { seq: rt.nextSeq++, ts: new Date().toISOString(), line, source };
	rt.logs.push(entry);
	if (rt.logs.length > LOG_LIMIT) rt.logs.splice(0, rt.logs.length - LOG_LIMIT);
	if (
		source === 'stdout' &&
		rt.startupMs === null &&
		rt.launchAt !== null &&
		/\bDone \(/.test(line)
	) {
		rt.startupMs = Date.now() - rt.launchAt;
		rt.launchAt = null;
		rt.startupFailure = null;
		emitState(rt);
	}
	for (const listener of rt.logListeners) listener(entry);
}

function stateOf(rt: Runtime): RuntimeState {
	return {
		name: rt.name,
		status: rt.status,
		pid: rt.pid,
		startedAt: rt.startedAt,
		stoppedAt: rt.stoppedAt,
		exitCode: rt.exitCode,
		restarts: rt.restartCount,
		restartAt: rt.restartTimer ? rt.restartAt : null,
		startupMs: rt.startupMs,
		stopMs: rt.stopMs,
		startupFailure: rt.startupFailure ?? null
	};
}

function emitState(rt: Runtime): void {
	const state = stateOf(rt);
	for (const listener of rt.stateListeners) listener(state);
}

export interface ProcessMetrics {
	pid: number | null;
	status: RuntimeState['status'];
	cpuPercent: number | null;
	memoryBytes: number | null;
	startedAt: string | null;
	stoppedAt: string | null;
	startupMs: number | null;
	stopMs: number | null;
	uptimeMs: number | null;
}

/** Root pid plus descendants (run.sh style launch scripts are bash wrappers around java). */
function readPidTree(rootPid: number): number[] {
	const pids = [rootPid];
	const queue = [rootPid];
	while (queue.length > 0) {
		const pid = queue.shift();
		if (pid === undefined) break;
		try {
			const children = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim();
			for (const part of children.split(/\s+/)) {
				const child = Number(part);
				if (Number.isInteger(child) && child > 0 && !pids.includes(child)) {
					pids.push(child);
					queue.push(child);
				}
			}
		} catch {
			// process exited or /proc entry unavailable
		}
	}
	return pids;
}

/** Current-ish CPU% and RSS for a server's process tree, read from /proc. CPU% is per core (100 = one core). */
export async function collectRuntimeMetrics(name: string): Promise<ProcessMetrics> {
	const rt = runtimeFor(name);
	const base = {
		pid: rt.pid,
		status: rt.status,
		startedAt: rt.startedAt,
		stoppedAt: rt.stoppedAt,
		startupMs: rt.startupMs,
		stopMs: rt.stopMs,
		uptimeMs: rt.process && rt.startedAt ? Date.now() - Date.parse(rt.startedAt) : null
	};
	if (!rt.process || !rt.pid) {
		rt.cpuSample = null;
		return { ...base, cpuPercent: null, memoryBytes: null };
	}
	let ticks = 0;
	let memoryBytes = 0;
	let readAny = false;
	for (const pid of readPidTree(rt.pid)) {
		try {
			const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
			const close = stat.lastIndexOf(')');
			if (close >= 0) {
				const fields = stat.slice(close + 2).split(' ');
				const total = Number(fields[11]) + Number(fields[12]);
				if (Number.isFinite(total)) {
					ticks += total;
					readAny = true;
				}
			}
		} catch {
			// process exited mid-read
		}
		try {
			const status = readFileSync(`/proc/${pid}/status`, 'utf8');
			const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
			if (match) memoryBytes += Number(match[1]) * 1024;
		} catch {
			// process exited mid-read
		}
	}
	if (!readAny) {
		rt.cpuSample = null;
		return { ...base, cpuPercent: null, memoryBytes: null };
	}
	const now = Date.now();
	let cpuPercent: number | null = null;
	if (rt.cpuSample && now > rt.cpuSample.at && ticks >= rt.cpuSample.ticks) {
		cpuPercent = ((ticks - rt.cpuSample.ticks) * 1000) / (now - rt.cpuSample.at);
	} else if (rt.startedAt) {
		const elapsed = now - Date.parse(rt.startedAt);
		if (elapsed > 500) cpuPercent = (ticks * 1000) / elapsed;
	}
	rt.cpuSample = { ticks, at: now };
	return {
		...base,
		cpuPercent: cpuPercent === null ? null : Math.round(cpuPercent * 10) / 10,
		memoryBytes: memoryBytes > 0 ? memoryBytes : null
	};
}

export function getSnapshot(name: string, includeLogs = true): RuntimeSnapshot {
	const rt = runtimeFor(name);
	return { ...stateOf(rt), logs: includeLogs ? [...rt.logs] : [] };
}

export function subscribe(
	name: string,
	handlers: { onLog?: LogListener; onState?: StateListener }
): () => void {
	const rt = runtimeFor(name);
	if (handlers.onLog) rt.logListeners.add(handlers.onLog);
	if (handlers.onState) rt.stateListeners.add(handlers.onState);
	return () => {
		if (handlers.onLog) rt.logListeners.delete(handlers.onLog);
		if (handlers.onState) rt.stateListeners.delete(handlers.onState);
	};
}

function attachStream(rt: Runtime, stream: NodeJS.ReadableStream | null, source: 'stdout' | 'stderr') {
	if (!stream) return;
	stream.on('data', (chunk: Buffer | string) => {
		const text = (rt.partial.get(source) ?? '') + chunk.toString();
		const lines = text.split(/\r?\n/);
		rt.partial.set(source, lines.pop() ?? '');
		for (const line of lines) appendLog(rt, line, source);
	});
}

function lastErrorLine(rt: Runtime): string | null {
	const logs = rt.logs;
	for (let i = logs.length - 1; i >= Math.max(0, logs.length - 80); i--) {
		const line = logs[i].line.trim();
		if (line && /\b(ERROR|FATAL|SEVERE)\b|Exception|NoClassDefFoundError|ClassNotFoundException/i.test(line)) {
			return line.length > 220 ? `${line.slice(0, 220)}…` : line;
		}
	}
	return null;
}

function flushPartial(rt: Runtime): void {
	for (const source of ['stdout', 'stderr'] as const) {
		const rest = rt.partial.get(source);
		if (rest) appendLog(rt, rest, source);
		rt.partial.set(source, '');
	}
}

function waitForExit(child: ChildProcess, ms: number): Promise<boolean> {
	if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
	const { promise, resolve } = Promise.withResolvers<boolean>();
	const timer = setTimeout(() => {
		child.off('exit', onExit);
		resolve(false);
	}, ms);
	const onExit = () => {
		clearTimeout(timer);
		resolve(true);
	};
	child.once('exit', onExit);
	return promise;
}

async function scheduleRestart(name: string, rt: Runtime): Promise<void> {
	let config: ServerConfig;
	try {
		({ config } = await readInstance(name));
	} catch {
		return;
	}
	if (!config.restart.onCrash) return;
	const now = Date.now();
	const windowMs = config.restart.crashWindowMinutes * 60_000;
	rt.crashTimes = rt.crashTimes.filter((t) => now - t < windowMs);
	rt.crashTimes.push(now);
	if (config.restart.maxCrashes > 0 && rt.crashTimes.length > config.restart.maxCrashes) {
		appendLog(
			rt,
			`Crash limit reached (${config.restart.maxCrashes} crashes in ${config.restart.crashWindowMinutes} min); not restarting`,
			'system'
		);
		rt.status = 'crashed';
		emitState(rt);
		return;
	}
	const delayMs = config.restart.delaySeconds * 1000;
	rt.restartCount += 1;
	rt.restartAt = Date.now() + delayMs;
	appendLog(
		rt,
		`Restarting in ${config.restart.delaySeconds}s (crash ${rt.crashTimes.length}${
			config.restart.maxCrashes > 0 ? `/${config.restart.maxCrashes}` : ''
		} in window)`,
		'system'
	);
	rt.restartTimer = setTimeout(() => {
		rt.restartTimer = null;
		rt.restartAt = null;
		void startServer(name, { auto: true });
	}, delayMs);
	emitState(rt);
}

export async function startServer(name: string, opts: { auto?: boolean } = {}): Promise<void> {
	const rt = runtimeFor(name);
	if (rt.process || rt.status === 'starting') return;
	if (rt.restartTimer) {
		clearTimeout(rt.restartTimer);
		rt.restartTimer = null;
		rt.restartAt = null;
	}
	rt.stopping = false;
	rt.status = 'starting';
	rt.exitCode = null;
	rt.startupFailure = null;
	rt.startupMs = null;
	rt.launchAt = null;
	rt.stopStartedAt = null;
	rt.cpuSample = null;
	emitState(rt);

	try {
		const { config } = await readInstance(name);
		const dir = instanceDir(name);
		const eula = path.join(dir, 'eula.txt');
		try {
			await fs.access(eula);
		} catch {
			await fs.writeFile(eula, 'eula=true\n');
		}
		await updateProperties(dir, { 'server-port': String(config.port) });

		const log = (line: string) => appendLog(rt, line, 'system');
		log(`${opts.auto ? 'Auto-starting' : 'Starting'} ${config.displayName}…`);
		await maybeStartupBackup(name, config, log);
		const spec = await ensureLaunchSpec(name, config, log);
		const java = config.javaPath || JAVA_BIN;
		const memoryArgs = [
			`-Xms${config.minMemoryMb}M`,
			`-Xmx${config.maxMemoryMb}M`,
			...config.extraJvmArgs.filter((arg) => arg.trim())
		];
		const usesJava = spec.executable === java || spec.executable === 'java';
		const args = usesJava ? [...memoryArgs, ...spec.args] : spec.args;

		const child = spawn(spec.executable, args, { cwd: dir });
		let spawned = false;
		rt.process = child;
		rt.pid = child.pid ?? null;
		const spawnedAt = Date.now();
		rt.startedAt = new Date(spawnedAt).toISOString();
		rt.launchAt = spawnedAt;
		rt.startupMs = null;
		rt.stopStartedAt = null;
		rt.cpuSample = null;
		rt.status = 'running';
		emitState(rt);
		log(`Started process ${child.pid ?? '?'}: ${spec.executable} ${args.join(' ')}`);

		attachStream(rt, child.stdout, 'stdout');
		attachStream(rt, child.stderr, 'stderr');

		child.on('spawn', () => {
			spawned = true;
		});
		child.on('error', (err) => {
			if (!spawned) {
				appendLog(rt, `Failed to start process: ${err.message}`, 'system');
				rt.startupFailure = {
					at: new Date().toISOString(),
					reason: `Failed to start process: ${err.message}`
				};
				void clearPidFile(dir);
				if (rt.process === child) {
					rt.process = null;
					rt.pid = null;
					rt.status = 'crashed';
					emitState(rt);
				}
			} else {
				appendLog(rt, `Process error: ${err.message}`, 'system');
			}
		});
		child.on('exit', (code, signal) => {
			flushPartial(rt);
			if (rt.process !== child) return;
			rt.process = null;
			rt.pid = null;
			rt.exitCode = code;
			void clearPidFile(dir);
			const graceful = rt.stopping;
			rt.stopping = false;
			rt.stoppedAt = new Date().toISOString();
			if (graceful && rt.stopStartedAt !== null) {
				rt.stopMs = Date.now() - rt.stopStartedAt;
			}
			if (!graceful && rt.startupMs === null) {
				const detail = lastErrorLine(rt);
				rt.startupFailure = {
					at: new Date().toISOString(),
					reason: `Exited before becoming ready (exit code ${code ?? 'null'}${
						signal ? `, signal ${signal}` : ''
					})${detail ? `: ${detail}` : ''}`
				};
			}
			rt.stopStartedAt = null;
			rt.launchAt = null;
			rt.cpuSample = null;
			// A requested stop stays in 'stopping' until shutdown backups finish in stopServer().
			rt.status = graceful ? 'stopping' : 'crashed';
			appendLog(
				rt,
				graceful
					? `Server stopped (exit code ${code ?? 'null'})`
					: `Server exited unexpectedly (exit code ${code ?? 'null'}${signal ? `, signal ${signal}` : ''})`,
				'system'
			);
			emitState(rt);
			if (!graceful) void scheduleRestart(name, rt);
		});
		// Persist the pid only after exit/error listeners are attached, so an instant exit isn't missed.
		if (child.pid) await fs.writeFile(path.join(dir, PID_FILE), String(child.pid)).catch(() => {});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		appendLog(rt, `Failed to start: ${message}`, 'system');
		rt.status = 'crashed';
		rt.process = null;
		rt.pid = null;
		rt.startupFailure = {
			at: new Date().toISOString(),
			reason: `Failed to start: ${message}`
		};
		emitState(rt);
	}
}

export async function stopServer(name: string, opts: { timeoutMs?: number } = {}): Promise<void> {
	const rt = runtimeFor(name);
	if (rt.restartTimer) {
		clearTimeout(rt.restartTimer);
		rt.restartTimer = null;
		rt.restartAt = null;
		appendLog(rt, 'Cancelled scheduled restart', 'system');
	}
	const child = rt.process;
	if (!child) {
		if (rt.status !== 'stopped') {
			rt.status = 'stopped';
			emitState(rt);
		}
		return;
	}
	rt.stopping = true;
	rt.stopStartedAt = Date.now();
	rt.status = 'stopping';
	emitState(rt);
	appendLog(rt, 'Stopping server…', 'system');
	try {
		child.stdin?.write('stop\n');
	} catch {
		// stdin already closed; fall through to signals
	}
	let exited = await waitForExit(child, opts.timeoutMs ?? 60_000);
	if (!exited) {
		appendLog(rt, 'Server did not stop in time; sending SIGTERM', 'system');
		child.kill('SIGTERM');
		exited = await waitForExit(child, 10_000);
	}
	if (!exited) {
		appendLog(rt, 'Sending SIGKILL', 'system');
		child.kill('SIGKILL');
		await waitForExit(child, 5_000);
	}
	const log = (line: string) => appendLog(rt, line, 'system');
	try {
		const { config } = await readInstance(name);
		await maybeShutdownBackup(name, config, log);
	} catch (err) {
		log(`Shutdown backup skipped: ${err instanceof Error ? err.message : String(err)}`);
	}
	if (rt.status === 'stopping') {
		rt.status = 'stopped';
		emitState(rt);
	}
}

export async function killServer(name: string): Promise<void> {
	const rt = runtimeFor(name);
	const child = rt.process;
	if (!child) return;
	rt.stopping = true;
	rt.stopStartedAt ??= Date.now();
	appendLog(rt, 'Killing server process', 'system');
	child.kill('SIGKILL');
	await waitForExit(child, 5_000);
	if (rt.status === 'stopping') {
		rt.status = 'stopped';
		emitState(rt);
	}
}

export async function restartServer(name: string): Promise<void> {
	await stopServer(name);
	await startServer(name);
}

/** Append a system line to a server's console (used by background jobs like modpack installs). */
export function logSystem(name: string, line: string): void {
	appendLog(runtimeFor(name), line, 'system');
}

export function sendCommand(name: string, command: string): boolean {
	const rt = runtimes.get(name);
	if (!rt?.process?.stdin?.writable) return false;
	rt.process.stdin.write(command.replace(/[\r\n]+/g, ' ') + '\n');
	appendLog(rt, `> ${command}`, 'system');
	return true;
}

export async function forgetRuntime(name: string): Promise<void> {
	let dir: string;
	try {
		dir = instanceDir(name);
	} catch {
		return;
	}
	const rt = runtimes.get(name);
	if (rt) {
		if (rt.restartTimer) {
			clearTimeout(rt.restartTimer);
			rt.restartTimer = null;
			rt.restartAt = null;
		}
		const child = rt.process;
		if (child) {
			rt.stopping = true;
			child.kill('SIGKILL');
			await waitForExit(child, 5_000);
		}
		runtimes.delete(name);
	}
	// Also handle a server started by a previous panel process.
	try {
		const pid = Number((await fs.readFile(path.join(dir, PID_FILE), 'utf8')).trim());
		if (Number.isInteger(pid) && pid > 0 && (await pidOwnedByInstance(pid, dir))) {
			await killOrphanPid(pid);
		}
		await clearPidFile(dir);
	} catch {
		// no pid file
	}
}

export async function autostartAll(): Promise<void> {
	let instances;
	try {
		instances = await listInstances();
	} catch (err) {
		console.error('[process] autostart failed:', err);
		return;
	}
	for (const { name, config } of instances) {
		if (!config.autoStart) continue;
		const rt = runtimes.get(name);
		if (rt?.process || rt?.status === 'starting') continue;
		void startServer(name, { auto: true });
	}
}

if (!store.__mcPanelAutostarted) {
	store.__mcPanelAutostarted = true;
	setTimeout(async () => {
		await sweepOrphans();
		await autostartAll();
	}, 1500);
	// Periodically rescan the servers directory so manually placed servers get detected/imported.
	const scan = setInterval(() => {
		void listInstances().catch(() => {});
	}, 10_000);
	scan.unref();
}
