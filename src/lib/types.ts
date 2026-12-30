export const LOADERS = ['vanilla', 'fabric', 'forge', 'neoforge'] as const;
export type Loader = (typeof LOADERS)[number];

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed';

export interface RestartConfig {
	onCrash: boolean;
	delaySeconds: number;
	maxCrashes: number;
	crashWindowMinutes: number;
}

export interface BackupConfig {
	enabled: boolean;
	cron: string;
	onStartup: boolean;
	onShutdown: boolean;
	retention: number;
}

export interface ServerConfig {
	displayName: string;
	loader: Loader;
	mcVersion: string;
	loaderVersion: string;
	port: number;
	minMemoryMb: number;
	maxMemoryMb: number;
	javaPath: string;
	extraJvmArgs: string[];
	autoStart: boolean;
	restart: RestartConfig;
	backups: BackupConfig;
	accent: string;
	createdAt: string;
}

export interface ServerInstance {
	name: string;
	config: ServerConfig;
}

export interface ServerSummary {
	name: string;
	displayName: string;
	accent: string;
	loader: Loader;
	mcVersion: string;
}

export type LogSource = 'stdout' | 'stderr' | 'system';

export interface LogLine {
	seq: number;
	ts: string;
	line: string;
	source: LogSource;
}

export interface RuntimeState {
	name: string;
	status: ServerStatus;
	pid: number | null;
	startedAt: string | null;
	exitCode: number | null;
	restarts: number;
	/** Epoch ms of a scheduled auto-restart, or null. */
	restartAt: number | null;
}

export interface RuntimeSnapshot extends RuntimeState {
	logs: LogLine[];
}
