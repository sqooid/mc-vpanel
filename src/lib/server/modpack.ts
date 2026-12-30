import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { unzipSync } from 'fflate';
import type { Loader, ManualMod, ModpackConfig } from '#lib/types.js';
import {
	forgeCdnHeaders,
	getFile,
	getModInfo,
	resolveDownloadUrl,
	type CfFileDetails
} from './curseforge.js';
import { instanceDir, readInstance, updateInstance } from './instances.js';
import { logSystem } from './process.js';

interface Manifest {
	minecraft?: {
		version?: string;
		modLoaders?: { id: string; primary?: boolean }[];
	};
	files?: { projectID: number; fileID: number; required?: boolean }[];
	overrides?: string;
}

const store = globalThis as unknown as { __mcPanelModpackInstalls?: Set<string> };
const activeInstalls = (store.__mcPanelModpackInstalls ??= new Set<string>());

export function isModpackInstallActive(name: string): boolean {
	return activeInstalls.has(name);
}

async function exists(target: string): Promise<boolean> {
	try {
		await fs.access(target);
		return true;
	} catch {
		return false;
	}
}

async function downloadToFile(url: string, dest: string): Promise<void> {
	const res = await fetch(url, { redirect: 'follow', headers: forgeCdnHeaders(url) });
	if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);
	await fs.mkdir(path.dirname(dest), { recursive: true });
	const tmp = `${dest}.part`;
	await pipeline(
		Readable.fromWeb(res.body as unknown as WebReadableStream),
		createWriteStream(tmp)
	);
	await fs.rename(tmp, dest);
}

/** Prism Launcher also falls back to Modrinth for CurseForge files without a download URL (by SHA1). */
async function lookupModrinthBySha1(hashes: string[]): Promise<Record<string, { url: string }>> {
	if (hashes.length === 0) return {};
	try {
		const res = await fetch('https://api.modrinth.com/v2/version_files', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'user-agent': 'mc-panel/1.0 (self-hosted minecraft server panel)'
			},
			body: JSON.stringify({ hashes, algorithm: 'sha1' })
		});
		if (!res.ok) return {};
		const data = (await res.json()) as Record<
			string,
			{ files?: { url?: string; primary?: boolean }[] }
		>;
		const found: Record<string, { url: string }> = {};
		for (const [hash, version] of Object.entries(data)) {
			const file = version.files?.find((entry) => entry.primary) ?? version.files?.[0];
			if (file?.url) found[hash] = { url: file.url };
		}
		return found;
	} catch {
		return {};
	}
}

function parseLoader(loaderId: string): { loader: Loader; version: string } | null {
	const match = /^(neoforge|forge|fabric)-(.+)$/i.exec(loaderId.trim());
	if (!match) return null;
	const name = match[1].toLowerCase();
	if (name !== 'neoforge' && name !== 'forge' && name !== 'fabric') return null;
	return { loader: name, version: match[2] };
}

async function writeErrorState(name: string, modId: number, fileId: number, message: string) {
	try {
		const { config } = await readInstance(name);
		const previous = config.modpack;
		const next: ModpackConfig = {
			modId: previous?.modId ?? modId,
			fileId: previous?.fileId ?? fileId,
			name: previous?.name ?? '',
			versionName: previous?.versionName ?? '',
			fileName: previous?.fileName ?? '',
			status: 'error',
			error: message,
			installedAt: previous?.installedAt ?? null,
			manual: previous?.manual ?? [],
			uploaded: previous?.uploaded ?? []
		};
		await updateInstance(name, { modpack: next });
	} catch {
		// instance gone or config unreadable
	}
}

async function installModpack(name: string, modId: number, fileId: number): Promise<void> {
	const dir = instanceDir(name);
	const log = (line: string) => logSystem(name, `[modpack] ${line}`);
	try {
		log('Fetching modpack details from CurseForge…');
		const modInfo = await getModInfo(modId);
		const file = await getFile(modId, fileId);
		const base: ModpackConfig = {
			modId,
			fileId,
			name: modInfo.name,
			versionName: file.displayName,
			fileName: file.fileName,
			status: 'downloading',
			error: null,
			installedAt: null,
			manual: [],
			uploaded: []
		};
		await updateInstance(name, { modpack: base });

		const zipUrl = file.downloadUrl ?? (await resolveDownloadUrl(modId, fileId));
		if (!zipUrl) {
			throw new Error(
				`This modpack file is not downloadable through the CurseForge API. Download it manually from ${modInfo.websiteUrl}/files/${fileId} and upload it in the Files tab.`
			);
		}
		const zipPath = path.join(dir, '.modpack.zip');
		log(`Downloading ${modInfo.name} ${file.displayName}…`);
		await downloadToFile(zipUrl, zipPath);
		const zip = unzipSync(new Uint8Array(await fs.readFile(zipPath)));
		await fs.rm(zipPath, { force: true });

		const manifestRaw = zip['manifest.json'];
		if (!manifestRaw) throw new Error('Modpack archive does not contain manifest.json');
		const manifest = JSON.parse(Buffer.from(manifestRaw).toString('utf8')) as Manifest;

		const overridesRoot = `${(manifest.overrides ?? 'overrides').replace(/\/+$/, '')}/`;
		let extracted = 0;
		for (const [entryPath, data] of Object.entries(zip)) {
			if (!entryPath.startsWith(overridesRoot) || entryPath.endsWith('/')) continue;
			const rel = entryPath.slice(overridesRoot.length);
			if (!rel || rel.split('/').includes('..')) continue;
			const dest = path.join(dir, rel);
			await fs.mkdir(path.dirname(dest), { recursive: true });
			await fs.writeFile(dest, data);
			extracted += 1;
		}
		log(`Extracted ${extracted} override files`);

		const loaderIds = manifest.minecraft?.modLoaders ?? [];
		const primaryLoader = loaderIds.find((entry) => entry.primary) ?? loaderIds[0];
		const parsedLoader = primaryLoader ? parseLoader(primaryLoader.id) : null;
		const mcVersion = manifest.minecraft?.version ?? '';
		const patch: Record<string, unknown> = {};
		if (parsedLoader) {
			patch.loader = parsedLoader.loader;
			patch.loaderVersion = parsedLoader.version;
		}
		if (mcVersion) patch.mcVersion = mcVersion;
		if (Object.keys(patch).length > 0) await updateInstance(name, patch);
		log(
			`Manifest: ${manifest.files?.length ?? 0} mods, Minecraft ${mcVersion || '?'}, loader ${
				parsedLoader ? `${parsedLoader.loader} ${parsedLoader.version}` : (primaryLoader?.id ?? 'unknown')
			}`
		);

		const files = manifest.files ?? [];
		const modsDir = path.join(dir, 'mods');
		await fs.mkdir(modsDir, { recursive: true });
		const manual: ManualMod[] = [];
		const queue = [...files];
		const fallbackCandidates: {
			entry: { projectID: number; fileID: number };
			detail: CfFileDetails;
		}[] = [];
		let downloaded = 0;
		let failed = 0;
		let processed = 0;
		let fallbackResolved = 0;

		const registerManual = async (
			entry: { projectID: number; fileID: number },
			fileName: string
		) => {
			const info = await getModInfo(entry.projectID).catch(() => ({
				name: `Project ${entry.projectID}`,
				websiteUrl: `https://www.curseforge.com/projects/${entry.projectID}`
			}));
			const safeName = path.basename(fileName);
			manual.push({
				projectId: entry.projectID,
				fileId: entry.fileID,
				name: info.name,
				fileName: safeName,
				url: `${info.websiteUrl}/files/${entry.fileID}`
			});
			log(`Manual download required: ${info.name} (${safeName})`);
		};

		const worker = async () => {
			while (queue.length > 0) {
				const entry = queue.shift();
				if (!entry) break;
				try {
					const detail = await getFile(entry.projectID, entry.fileID);
					const downloadUrl =
						detail.downloadUrl ??
						(await resolveDownloadUrl(entry.projectID, entry.fileID));
					if (downloadUrl) {
						const dest = path.join(modsDir, path.basename(detail.fileName));
						if (!(await exists(dest))) await downloadToFile(downloadUrl, dest);
						downloaded += 1;
					} else if (detail.sha1) {
						fallbackCandidates.push({ entry, detail });
					} else {
						await registerManual(entry, detail.fileName);
					}
				} catch (err) {
					failed += 1;
					const message = err instanceof Error ? err.message : String(err);
					log(`Failed ${entry.projectID}/${entry.fileID}: ${message}`);
					await registerManual(entry, `mod-${entry.fileID}.jar`);
				}
				processed += 1;
				if (processed % 10 === 0) log(`Progress: ${processed}/${files.length}`);
			}
		};

		await Promise.all(
			Array.from({ length: Math.max(1, Math.min(4, files.length)) }, () => worker())
		);

		if (fallbackCandidates.length > 0) {
			log(
				`${fallbackCandidates.length} mods have no CurseForge download link; trying Modrinth fallback by SHA1…`
			);
			const hashes = [
				...new Set(
					fallbackCandidates
						.map((candidate) => candidate.detail.sha1)
						.filter((hash): hash is string => Boolean(hash))
				)
			];
			const found = await lookupModrinthBySha1(hashes);
			for (const candidate of fallbackCandidates) {
				const match = candidate.detail.sha1 ? found[candidate.detail.sha1] : undefined;
				if (match) {
					try {
						const dest = path.join(modsDir, path.basename(candidate.detail.fileName));
						if (!(await exists(dest))) await downloadToFile(match.url, dest);
						downloaded += 1;
						fallbackResolved += 1;
						continue;
					} catch (err) {
						failed += 1;
						log(
							`Modrinth fallback download failed for ${candidate.detail.fileName}: ${
								err instanceof Error ? err.message : String(err)
							}`
						);
					}
				}
				await registerManual(candidate.entry, candidate.detail.fileName);
			}
			if (fallbackResolved > 0) log(`Modrinth fallback downloaded ${fallbackResolved} mods`);
		}

		manual.sort((a, b) => a.name.localeCompare(b.name));
		const done: ModpackConfig = {
			...base,
			status: 'ready',
			error: failed > 0 ? `${failed} mods failed to resolve and are listed for manual download` : null,
			installedAt: new Date().toISOString(),
			manual
		};
		await updateInstance(name, { modpack: done });
		log(`Modpack installed: ${downloaded} downloaded, ${manual.length} need manual download`);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		log(`Modpack install failed: ${message}`);
		await writeErrorState(name, modId, fileId, message);
	}
}

export function startModpackInstall(name: string, modId: number, fileId: number): void {
	if (activeInstalls.has(name)) return;
	activeInstalls.add(name);
	void installModpack(name, modId, fileId).finally(() => activeInstalls.delete(name));
}

/** Find a manual-download entry by CurseForge file id (used for manual uploads). */
export async function manualModForFile(
	name: string,
	fileId: number
): Promise<{ entry: ManualMod; modsDir: string } | null> {
	const { config } = await readInstance(name);
	const entry = config.modpack?.manual.find((item) => item.fileId === fileId);
	if (!entry) return null;
	return { entry, modsDir: path.join(instanceDir(name), 'mods') };
}

export async function recordManualUpload(name: string, fileId: number): Promise<ModpackConfig | null> {
	const { config } = await readInstance(name);
	const pack = config.modpack;
	if (!pack) return null;
	const entry = pack.manual.find((item) => item.fileId === fileId);
	if (!entry) return pack;
	if (!pack.uploaded.includes(entry.fileName)) {
		await updateInstance(name, { modpack: { ...pack, uploaded: [...pack.uploaded, entry.fileName] } });
	}
	return (await readInstance(name)).config.modpack;
}
