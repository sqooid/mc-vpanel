import { spawn, type ChildProcess } from 'node:child_process';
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
	for (const listener of rt.logListeners) listener(entry);
}

function stateOf(rt: Runtime): RuntimeState {
	return {
		name: rt.name,
		status: rt.status,
		pid: rt.pid,
		startedAt: rt.startedAt,
		exitCode: rt.exitCode,
		restarts: rt.restartCount,
		restartAt: rt.restartTimer ? rt.restartAt : null
	};
}

function emitState(rt: Runtime): void {
	const state = stateOf(rt);
	for (const listener of rt.stateListeners) listener(state);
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
		if (child.pid) await fs.writeFile(path.join(dir, PID_FILE), String(child.pid)).catch(() => {});
		rt.startedAt = new Date().toISOString();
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
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		appendLog(rt, `Failed to start: ${message}`, 'system');
		rt.status = 'crashed';
		rt.process = null;
		rt.pid = null;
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
}
