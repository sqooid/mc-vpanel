import { statfs } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { json } from '@sveltejs/kit';
import { errorResponse } from '#lib/server/http.js';
import { instanceDir, readInstance } from '#lib/server/instances.js';
import { collectRuntimeMetrics } from '#lib/server/process.js';
import type { ServerMetrics } from '#lib/types.js';
import type { RequestHandler } from './$types';

const statfsAsync = promisify(statfs);
const DIR_SIZE_TTL_MS = 30_000;

const cacheStore = globalThis as unknown as {
	__mcPanelDirSizes?: Map<string, { at: number; bytes: number }>;
};
const dirSizeCache = (cacheStore.__mcPanelDirSizes ??= new Map());

async function directorySize(dir: string): Promise<number> {
	let total = 0;
	let entries;
	try {
		entries = await fs.readdir(dir, { withFileTypes: true });
	} catch {
		return 0;
	}
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			total += await directorySize(full);
		} else if (entry.isFile()) {
			try {
				total += (await fs.stat(full)).size;
			} catch {
				// file vanished
			}
		}
	}
	return total;
}

async function cachedDirectorySize(name: string, dir: string): Promise<number> {
	const now = Date.now();
	const cached = dirSizeCache.get(name);
	if (cached && now - cached.at < DIR_SIZE_TTL_MS) return cached.bytes;
	const bytes = await directorySize(dir);
	dirSizeCache.set(name, { at: now, bytes });
	return bytes;
}

export const GET: RequestHandler = async ({ params }) => {
	try {
		const { config } = await readInstance(params.name);
		const dir = instanceDir(params.name);
		const [proc, storageBytes, disk] = await Promise.all([
			collectRuntimeMetrics(params.name),
			cachedDirectorySize(params.name, dir),
			statfsAsync(dir).catch(() => null)
		]);
		const metrics: ServerMetrics = {
			...proc,
			memoryLimitBytes: config.maxMemoryMb * 1024 * 1024,
			storageBytes,
			diskFreeBytes: disk ? Number(disk.bavail) * Number(disk.bsize) : null,
			diskTotalBytes: disk ? Number(disk.blocks) * Number(disk.bsize) : null
		};
		return json(metrics);
	} catch (err) {
		return errorResponse(err);
	}
};
