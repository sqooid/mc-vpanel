import type { CfModpack, CfModpackFile } from '#lib/types.js';

const CF_BASE = 'https://api.curseforge.com/v1';
const CF_GAME_ID = 432;
const CF_MODPACK_CLASS_ID = 4471;

export class CurseForgeError extends Error {
	constructor(
		message: string,
		readonly status = 502
	) {
		super(message);
		this.name = 'CurseForgeError';
	}
}

export function isCurseForgeConfigured(): boolean {
	return Boolean((process.env.CURSEFORGE_API_KEY ?? '').trim());
}

function apiKey(): string {
	const key = (process.env.CURSEFORGE_API_KEY ?? '').trim();
	if (!key) {
		throw new CurseForgeError(
			'CurseForge API key is not configured. Add CURSEFORGE_API_KEY=<key> to the panel .env file (create one at https://console.curseforge.com).',
			503
		);
	}
	return key;
}

async function cfFetch<T>(path: string): Promise<T> {
	const key = apiKey();
	let res: Response;
	try {
		res = await fetch(`${CF_BASE}${path}`, {
			headers: { 'x-api-key': key, Accept: 'application/json' }
		});
	} catch (err) {
		throw new CurseForgeError(
			`CurseForge request failed: ${err instanceof Error ? err.message : String(err)}`
		);
	}
	if (!res.ok) {
		let detail = '';
		try {
			const body = (await res.json()) as { error?: string; message?: string };
			detail = body?.error ?? body?.message ?? '';
		} catch {
			// non-json error body
		}
		let suffix = detail ? `: ${detail}` : '';
		if (res.status === 403) {
			suffix =
				' — the API key was rejected. Check CURSEFORGE_API_KEY in the panel .env; keys created in the CurseForge for Studios console may need Minecraft mod access approval (see docs.curseforge.com/rest-api).';
		}
		throw new CurseForgeError(`CurseForge API error (HTTP ${res.status})${suffix}`, 502);
	}
	return (await res.json()) as T;
}

interface RawMod {
	id: number;
	name: string;
	slug: string;
	summary?: string;
	logo?: { thumbnailUrl?: string; url?: string } | null;
	downloadCount?: number;
	links?: { websiteUrl?: string };
}

interface RawFile {
	id: number;
	modId?: number;
	displayName?: string;
	fileName: string;
	releaseType?: number;
	fileDate?: string;
	fileLength?: number;
	gameVersions?: string[];
	downloadUrl?: string | null;
}

function mapModpack(raw: RawMod): CfModpack {
	return {
		id: raw.id,
		name: raw.name,
		slug: raw.slug,
		summary: raw.summary ?? '',
		logoUrl: raw.logo?.thumbnailUrl ?? raw.logo?.url ?? null,
		downloadCount: raw.downloadCount ?? 0
	};
}

function mapFile(raw: RawFile): CfModpackFile {
	return {
		id: raw.id,
		displayName: raw.displayName ?? raw.fileName,
		fileName: raw.fileName,
		releaseType: raw.releaseType ?? 1,
		gameVersions: Array.isArray(raw.gameVersions) ? raw.gameVersions : [],
		fileDate: raw.fileDate ?? '',
		fileLength: raw.fileLength ?? 0
	};
}

export async function searchModpacks(
	query: string,
	index = 0
): Promise<{ items: CfModpack[]; index: number; total: number }> {
	const params = new URLSearchParams({
		gameId: String(CF_GAME_ID),
		classId: String(CF_MODPACK_CLASS_ID),
		sortField: '2',
		sortOrder: 'desc',
		pageSize: '20',
		index: String(index)
	});
	if (query.trim()) params.set('searchFilter', query.trim());
	const json = await cfFetch<{ data?: RawMod[]; pagination?: { totalCount?: number } }>(
		`/mods/search?${params}`
	);
	const items = (json.data ?? []).map(mapModpack);
	return { items, index, total: json.pagination?.totalCount ?? items.length };
}

export async function listModpackFiles(
	modId: number,
	index = 0
): Promise<{ items: CfModpackFile[]; index: number; total: number }> {
	const params = new URLSearchParams({ pageSize: '30', index: String(index) });
	const json = await cfFetch<{ data?: RawFile[]; pagination?: { totalCount?: number } }>(
		`/mods/${modId}/files?${params}`
	);
	const items = (json.data ?? [])
		.map(mapFile)
		.sort((a, b) => b.fileDate.localeCompare(a.fileDate));
	return { items, index, total: json.pagination?.totalCount ?? items.length };
}

export interface CfFileDetails {
	id: number;
	modId: number;
	fileName: string;
	displayName: string;
	downloadUrl: string | null;
}

export async function getFile(modId: number, fileId: number): Promise<CfFileDetails> {
	const json = await cfFetch<{ data?: RawFile }>(`/mods/${modId}/files/${fileId}`);
	const raw = json.data;
	if (!raw) throw new CurseForgeError(`CurseForge file ${fileId} not found`, 404);
	return {
		id: raw.id,
		modId: raw.modId ?? modId,
		fileName: raw.fileName,
		displayName: raw.displayName ?? raw.fileName,
		downloadUrl: raw.downloadUrl ?? null
	};
}

export async function getModInfo(
	modId: number
): Promise<{ id: number; name: string; slug: string; websiteUrl: string }> {
	const json = await cfFetch<{ data?: RawMod }>(`/mods/${modId}`);
	const raw = json.data;
	if (!raw) throw new CurseForgeError(`CurseForge project ${modId} not found`, 404);
	return {
		id: raw.id,
		name: raw.name,
		slug: raw.slug,
		websiteUrl: raw.links?.websiteUrl ?? `https://www.curseforge.com/projects/${raw.id}`
	};
}

/** Resolve a direct download URL for a file; null when the author did not allow API distribution. */
export async function resolveDownloadUrl(modId: number, fileId: number): Promise<string | null> {
	try {
		const json = await cfFetch<{ data?: string | null }>(
			`/mods/${modId}/files/${fileId}/download-url`
		);
		return typeof json.data === 'string' && json.data ? json.data : null;
	} catch {
		return null;
	}
}
