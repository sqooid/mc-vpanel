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
