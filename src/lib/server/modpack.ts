import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { unzipSync } from 'fflate';
import type { ExtraMod, Loader, ManualMod, ModpackConfig } from '#lib/types.js';
import {
	forgeCdnHeaders,
	getFile,
	getModInfo,
	resolveDownloadUrl,
	type CfFileDetails
} from './curseforge.js';
import { FileError } from './files.js';
import { instanceDir, readInstance, updateInstance } from './instances.js';
import { runServerInstaller } from './jars.js';
import { INSTANCE_CONFIG_FILE, JAVA_BIN } from './paths.js';
import { logSystem } from './process.js';
import { updateProperties } from './properties.js';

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

/** Launcher scripts/docs shipped in server packs that the panel does not need. */
const PACK_SKIP_FILES: Record<string, true> = {
	'Install.bat': true,
	'Install.sh': true,
	'settings.bat': true,
	'settings.sh': true,
	'README.txt': true,
	'README_Troubleshooting_tips.txt': true
};

interface ServerArchiveInfo {
	installerJar: string | null;
	loader: Loader | null;
	mcVersion: string | null;
	loaderVersion: string | null;
}

function inspectServerArchive(
	zip: Record<string, Uint8Array>,
	gameVersions: string[]
): ServerArchiveInfo {
	let installerJar: string | null = null;
	const settings = zip['settings.sh'];
	if (settings) {
		const match = /INSTALL_JAR=["']?([^"'\s]+)["']?/.exec(
			Buffer.from(settings).toString('utf8')
		);
		if (match?.[1] && zip[match[1]]) installerJar = match[1];
	}
	if (!installerJar) {
		installerJar =
			Object.keys(zip).find(
				(entry) => !entry.includes('/') && /installer\.jar$/i.test(entry)
			) ?? null;
	}
	let loader: Loader | null = null;
	let loaderVersion: string | null = null;
	let mcVersion: string | null = null;
	if (installerJar) {
		const forge = /^forge-(.+?)-(.+?)-installer\.jar$/i.exec(installerJar);
		if (forge) {
			loader = 'forge';
			mcVersion = forge[1];
			loaderVersion = forge[2];
		}
		const neo = /^neoforge-(.+?)-installer\.jar$/i.exec(installerJar);
		if (neo) {
			loader = 'neoforge';
			loaderVersion = neo[1];
		}
	}
	mcVersion ??= gameVersions.find((v) => /^\d+(\.\d+)+$/.test(v)) ?? null;
	if (!loader) {
		const matched = gameVersions.find((v) => /^(forge|neoforge|fabric)$/i.test(v));
		if (matched) loader = matched.toLowerCase() as Loader;
	}
	return { installerJar, loader, mcVersion, loaderVersion };
}

/** Extract a ready-to-run server distribution into the instance dir. Returns the modpack's mod files. */
async function extractServerPack(
	dir: string,
	zip: Record<string, Uint8Array>
): Promise<{ extracted: number; trackedMods: Set<string> }> {
	let extracted = 0;
	const trackedMods = new Set<string>();
	for (const [entryPath, data] of Object.entries(zip)) {
		if (entryPath.endsWith('/')) continue;
		const rel = entryPath.replace(/\\/g, '/').replace(/^\/+/, '');
		const segments = rel.split('/');
		if (!rel || segments.includes('..') || segments.includes('')) continue;
		if (PACK_SKIP_FILES[rel] || rel === INSTANCE_CONFIG_FILE || rel === '.modpack.zip') continue;
		if (rel === '.panel.pid' || rel.startsWith('.panel') || rel === 'eula.txt') continue;
		const dest = path.join(dir, rel);
		await fs.mkdir(path.dirname(dest), { recursive: true });
		await fs.writeFile(dest, data);
		extracted += 1;
		if (segments.length === 2 && segments[0] === 'mods' && /\.jar$/i.test(segments[1])) {
			trackedMods.add(segments[1]);
		}
	}
	return { extracted, trackedMods };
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
			uploaded: previous?.uploaded ?? [],
			mods: previous?.mods ?? [],
			serverPack: previous?.serverPack ?? false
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
		const initial = await readInstance(name);
		const previousMods = initial.config.modpack?.mods ?? [];
		log('Fetching modpack details from CurseForge…');
		const modInfo = await getModInfo(modId);
		const requested = await getFile(modId, fileId);
		let archive = requested;
		if (!requested.isServerPack && requested.serverPackFileId) {
			try {
				const serverPack = await getFile(modId, requested.serverPackFileId);
				log(
					`Server pack available: ${serverPack.displayName} — downloading the server pack instead of the client pack`
				);
				archive = serverPack;
			} catch (err) {
				log(
					`Could not load server pack ${requested.serverPackFileId} (${
						err instanceof Error ? err.message : String(err)
					}); falling back to the selected file`
				);
			}
		}
		const usedServerPack = archive.isServerPack || archive.id !== requested.id;
		const base: ModpackConfig = {
			modId,
			fileId: requested.id,
			name: modInfo.name,
			versionName: requested.displayName,
			fileName: archive.fileName,
			status: 'downloading',
			error: null,
			installedAt: null,
			manual: [],
			uploaded: [],
			mods: [],
			serverPack: usedServerPack
		};
		await updateInstance(name, { modpack: base });

		if (previousMods.length > 0) {
			const modsDir = path.join(dir, 'mods');
			for (const mod of previousMods) {
				const safe = path.basename(mod);
				await fs.rm(path.join(modsDir, safe), { force: true });
				await fs.rm(path.join(modsDir, `${safe}.disabled`), { force: true });
			}
			log(`Removed ${previousMods.length} previously installed modpack mods`);
		}

		const zipUrl = archive.downloadUrl ?? (await resolveDownloadUrl(modId, archive.id));
		if (!zipUrl) {
			throw new Error(
				`This modpack file is not downloadable through the CurseForge API. Download it manually from ${modInfo.websiteUrl}/files/${archive.id} and upload it in the Files tab.`
			);
		}
		const zipPath = path.join(dir, '.modpack.zip');
		log(`Downloading ${modInfo.name} ${archive.displayName}…`);
		await downloadToFile(zipUrl, zipPath);
		const zip = unzipSync(new Uint8Array(await fs.readFile(zipPath)));
		await fs.rm(zipPath, { force: true });

		const manifestRaw = zip['manifest.json'];
		if (!manifestRaw) {
			// Ready-to-run server pack / server distribution (no CurseForge manifest inside).
			const info = inspectServerArchive(zip, archive.gameVersions);
			const { extracted, trackedMods } = await extractServerPack(dir, zip);
			log(`Server archive: extracted ${extracted} files, ${trackedMods.size} server mods`);
			const instancePatch: Record<string, unknown> = {};
			if (info.loader) instancePatch.loader = info.loader;
			if (info.mcVersion) instancePatch.mcVersion = info.mcVersion;
			if (info.loaderVersion) instancePatch.loaderVersion = info.loaderVersion;
			if (Object.keys(instancePatch).length > 0) await updateInstance(name, instancePatch);
			await updateProperties(dir, { 'server-port': String(initial.config.port) });
			if (info.installerJar) {
				const installerPath = path.join(dir, info.installerJar);
				if (await exists(installerPath)) {
					const java = initial.config.javaPath || JAVA_BIN || 'java';
					log(`Running bundled server installer ${info.installerJar}…`);
					try {
						await runServerInstaller(java, dir, info.installerJar, log);
					} catch (err) {
						throw new Error(
							`Server installer ${info.installerJar} failed: ${
								err instanceof Error ? err.message : String(err)
							}`
						);
					}
					await fs.rm(installerPath, { force: true });
					await fs.rm(`${installerPath}.log`, { force: true });
				}
			} else {
				log('No bundled server installer in archive; the loader will be installed on first start');
			}
			const serverDone: ModpackConfig = {
				...base,
				status: 'ready',
				error: null,
				installedAt: new Date().toISOString(),
				manual: [],
				uploaded: [],
				mods: [...trackedMods].sort(),
				serverPack: true
			};
			await updateInstance(name, { modpack: serverDone });
			log(`Server pack installed: ${trackedMods.size} mods, ready to start`);
			return;
		}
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
		const trackedMods = new Set<string>();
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
			trackedMods.add(safeName);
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
						const modFileName = path.basename(detail.fileName);
						const dest = path.join(modsDir, modFileName);
						if (!(await exists(dest))) await downloadToFile(downloadUrl, dest);
						trackedMods.add(modFileName);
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
						const modFileName = path.basename(candidate.detail.fileName);
						const dest = path.join(modsDir, modFileName);
						if (!(await exists(dest))) await downloadToFile(match.url, dest);
						trackedMods.add(modFileName);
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
			manual,
			mods: [...trackedMods].sort()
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

/**
 * Record a manually uploaded mod by file name. If it matches a manual-download entry,
 * that entry is marked uploaded.
 */
export async function recordManualUpload(
	name: string,
	fileName: string
): Promise<{ modpack: ModpackConfig | null; matched: boolean }> {
	const { config } = await readInstance(name);
	const pack = config.modpack;
	if (!pack) return { modpack: null, matched: false };
	const matched = pack.manual.some((entry) => entry.fileName === fileName);
	if (!matched || pack.uploaded.includes(fileName)) return { modpack: pack, matched };
	await updateInstance(name, {
		modpack: { ...pack, uploaded: [...pack.uploaded, fileName] }
	});
	return { modpack: (await readInstance(name)).config.modpack, matched: true };
}

const MOD_FILE_RE = /\.jar(\.disabled)?$/i;

function stripDisabled(file: string): string {
	return file.replace(/\.disabled$/i, '');
}

/** Old installs have no tracked mod list: treat the jar files currently installed as part of the modpack. */
async function ensureTrackedMods(name: string): Promise<void> {
	const configPath = path.join(instanceDir(name), INSTANCE_CONFIG_FILE);
	let raw: { modpack?: Record<string, unknown> } | null = null;
	try {
		raw = JSON.parse(await fs.readFile(configPath, 'utf8'));
	} catch {
		return;
	}
	if (!raw?.modpack || Array.isArray(raw.modpack.mods)) return;
	let files: string[] = [];
	try {
		files = (await fs.readdir(path.join(instanceDir(name), 'mods'))).filter((file) =>
			/\.jar$/i.test(file)
		);
	} catch {
		files = [];
	}
	const { config } = await readInstance(name);
	if (!config.modpack) return;
	await updateInstance(name, { modpack: { ...config.modpack, mods: files.sort() } });
}

/** Jars in mods/ that do not belong to the installed modpack (including disabled ones). */
export async function listExtraMods(name: string): Promise<ExtraMod[]> {
	await ensureTrackedMods(name);
	const { config } = await readInstance(name);
	const pack = config.modpack;
	if (!pack) return [];
	const tracked = new Set(pack.mods.map(stripDisabled));
	for (const entry of pack.manual) tracked.add(entry.fileName);
	for (const uploaded of pack.uploaded) tracked.add(uploaded);
	const modsDir = path.join(instanceDir(name), 'mods');
	let files: string[];
	try {
		files = await fs.readdir(modsDir);
	} catch {
		return [];
	}
	const extras: ExtraMod[] = [];
	for (const file of files) {
		if (!MOD_FILE_RE.test(file) || tracked.has(stripDisabled(file))) continue;
		try {
			const stat = await fs.stat(path.join(modsDir, file));
			if (!stat.isFile()) continue;
			extras.push({
				file,
				name: stripDisabled(file),
				enabled: !/\.disabled$/i.test(file),
				size: stat.size,
				mtimeMs: stat.mtimeMs
			});
		} catch {
			// removed while scanning
		}
	}
	return extras.sort((a, b) => a.name.localeCompare(b.name));
}

async function assertExtraMod(name: string, file: string): Promise<string> {
	if (!file || file !== path.basename(file) || !MOD_FILE_RE.test(file)) {
		throw new FileError('Invalid mod file name');
	}
	const extras = await listExtraMods(name);
	if (!extras.some((extra) => extra.file === file)) {
		throw new FileError('Not a non-modpack mod (it belongs to the modpack or is missing)', 404);
	}
	return path.join(instanceDir(name), 'mods');
}

export async function toggleExtraMod(name: string, file: string): Promise<void> {
	const modsDir = await assertExtraMod(name, file);
	const disabling = !/\.disabled$/i.test(file);
	const target = disabling ? `${file}.disabled` : stripDisabled(file);
	try {
		await fs.access(path.join(modsDir, target));
		throw new FileError(`A file named ${target} already exists`, 409);
	} catch (err) {
		if (err instanceof FileError) throw err;
	}
	await fs.rename(path.join(modsDir, file), path.join(modsDir, target));
}

export async function deleteExtraMod(name: string, file: string): Promise<void> {
	const modsDir = await assertExtraMod(name, file);
	await fs.rm(path.join(modsDir, file));
}
