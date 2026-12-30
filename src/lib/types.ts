export const LOADERS = ['vanilla', 'fabric', 'forge', 'neoforge'] as const;
export type Loader = (typeof LOADERS)[number];

export const LOADER_LABELS: Record<Loader, string> = {
	vanilla: 'Vanilla',
	fabric: 'Fabric',
	forge: 'Forge',
	neoforge: 'NeoForge'
};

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

export interface ManualMod {
	projectId: number;
	fileId: number;
	name: string;
	fileName: string;
	url: string;
}

export type ModpackStatus = 'pending' | 'downloading' | 'ready' | 'error';

export interface ModpackConfig {
	modId: number;
	fileId: number;
	name: string;
	versionName: string;
	fileName: string;
	status: ModpackStatus;
	error: string | null;
	installedAt: string | null;
	manual: ManualMod[];
	uploaded: string[];
	/** Mod file names (inside mods/) that belong to the modpack. */
	mods: string[];
	/** True when the installed archive was the modpack's server pack / ready server distribution. */
	serverPack: boolean;
}

export interface ExtraMod {
	/** Actual file name in mods/ (may end with .disabled). */
	file: string;
	/** Base name without .disabled. */
	name: string;
	enabled: boolean;
	size: number;
	mtimeMs: number;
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
	modpack: ModpackConfig | null;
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
	autoStart: boolean;
}

export type LogSource = 'stdout' | 'stderr' | 'system';

export interface LogLine {
	seq: number;
	ts: string;
	line: string;
	source: LogSource;
}

export interface StartupFailure {
	at: string;
	reason: string;
}

export interface RuntimeState {
	name: string;
	status: ServerStatus;
	pid: number | null;
	startedAt: string | null;
	/** ISO timestamp of the last process exit (stop, crash, or kill). */
	stoppedAt: string | null;
	exitCode: number | null;
	restarts: number;
	/** Epoch ms of a scheduled auto-restart, or null. */
	restartAt: number | null;
	/** Last startup duration: spawn → server "Done" line. */
	startupMs: number | null;
	/** Last requested stop duration: stop request → process exit. */
	stopMs: number | null;
	/** Set when the server exited or errored before ever becoming ready; cleared on next start/Done. */
	startupFailure: StartupFailure | null;
}

export interface OpenAiSettings {
	baseUrl: string;
	apiKey: string;
	model: string;
}

export interface GlobalSettings {
	/** How often the console metrics bar refreshes (seconds, 1-60, default 3). */
	metricsRefreshSeconds: number;
	openai: OpenAiSettings;
}

export interface PublicGlobalSettings {
	metricsRefreshSeconds: number;
	openai: {
		baseUrl: string;
		model: string;
		hasApiKey: boolean;
	};
}

export interface AgentContextItem {
	kind: string;
	label: string;
	text: string;
}

export interface AgentUserMessage {
	id: string;
	role: 'user';
	text: string;
	ts: string;
	contextLabels?: string[];
}

export interface AgentAssistantMessage {
	id: string;
	role: 'assistant';
	text: string;
	ts: string;
	streaming?: boolean;
	error?: boolean;
}

export interface AgentToolMessage {
	id: string;
	role: 'tool';
	toolName: string;
	label: string;
	args: unknown;
	status: 'running' | 'done' | 'error' | 'denied';
	result?: string;
	ts: string;
}

export type AgentMessage = AgentUserMessage | AgentAssistantMessage | AgentToolMessage;

export interface AgentApproval {
	id: string;
	toolName: string;
	label: string;
	args: unknown;
}

export interface AgentSnapshot {
	configured: boolean;
	model: string | null;
	status: 'idle' | 'running';
	transcript: AgentMessage[];
	pendingApproval: AgentApproval | null;
	error: string | null;
}

export interface ServerMetrics {
	pid: number | null;
	status: ServerStatus;
	cpuPercent: number | null;
	memoryBytes: number | null;
	memoryLimitBytes: number;
	storageBytes: number;
	diskFreeBytes: number | null;
	diskTotalBytes: number | null;
	startedAt: string | null;
	stoppedAt: string | null;
	startupMs: number | null;
	stopMs: number | null;
	uptimeMs: number | null;
}

export interface RuntimeSnapshot extends RuntimeState {
	logs: LogLine[];
}

export interface FileEntry {
	name: string;
	path: string;
	type: 'file' | 'dir';
	size: number;
	mtimeMs: number;
}

export interface BackupInfo {
	file: string;
	size: number;
	mtimeMs: number;
	createdAt: string;
}

export interface SystemdUnitStatus {
	exists: boolean;
	fragmentPath: string | null;
	loadState: string;
	activeState: string;
	subState: string;
	unitFileState: string;
	mainPid: number | null;
}

export interface SystemdStatus {
	available: boolean;
	linger: boolean | null;
	unit: SystemdUnitStatus;
	content: string | null;
	defaultContent: string;
	error?: string;
}

export interface CfModpack {
	id: number;
	name: string;
	slug: string;
	summary: string;
	logoUrl: string | null;
	downloadCount: number;
}

export interface CfModpackFile {
	id: number;
	displayName: string;
	fileName: string;
	releaseType: number;
	gameVersions: string[];
	fileDate: string;
	fileLength: number;
	isServerPack: boolean;
	/** File id of the server pack linked to this client file, if the author published one. */
	serverPackFileId: number | null;
}
