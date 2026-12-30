import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { FileEntry } from '#lib/types.js';
import { instanceDir } from './instances.js';

export class FileError extends Error {
	constructor(
		message: string,
		readonly status = 400
	) {
		super(message);
		this.name = 'FileError';
	}
}

const MAX_TEXT_SIZE = 2 * 1024 * 1024;

/** Resolve a user-supplied relative path inside the instance directory, refusing escapes. */
export function resolveInstancePath(name: string, relPath: string): string {
	const root = instanceDir(name);
	const cleaned = relPath.replace(/^[/\\]+/, '');
	if (cleaned.includes('\0')) throw new FileError('Invalid path');
	const abs = path.resolve(root, cleaned);
	if (abs !== root && !abs.startsWith(root + path.sep)) {
		throw new FileError('Path escapes the server directory', 403);
	}
	return abs;
}

function toRelPath(root: string, abs: string): string {
	return path.relative(root, abs).split(path.sep).join('/');
}

export async function listDirectory(name: string, relPath: string): Promise<FileEntry[]> {
	const root = instanceDir(name);
	const abs = resolveInstancePath(name, relPath);
	let entries;
	try {
		entries = await fs.readdir(abs, { withFileTypes: true });
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		if (code === 'ENOENT') throw new FileError('Directory not found', 404);
		if (code === 'ENOTDIR') throw new FileError('Not a directory');
		throw err;
	}
	const result: FileEntry[] = [];
	for (const entry of entries) {
		if (
			entry.name === '.panel.pid' ||
			entry.name === '.modpack.zip' ||
			entry.name.endsWith('.part')
		) {
			continue;
		}
		const full = path.join(abs, entry.name);
		try {
			const stat = await fs.stat(full);
			result.push({
				name: entry.name,
				path: toRelPath(root, full),
				type: stat.isDirectory() ? 'dir' : 'file',
				size: stat.size,
				mtimeMs: stat.mtimeMs
			});
		} catch {
			// dangling symlink or removed mid-scan; skip
		}
	}
	return result.sort((a, b) =>
		a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1
	);
}

export async function readTextFile(
	name: string,
	relPath: string
): Promise<{ content: string; size: number; mtimeMs: number }> {
	const abs = resolveInstancePath(name, relPath);
	let stat;
	try {
		stat = await fs.stat(abs);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new FileError('File not found', 404);
		throw err;
	}
	if (stat.isDirectory()) throw new FileError('Path is a directory');
	if (stat.size > MAX_TEXT_SIZE) {
		throw new FileError(
			`File is too large to edit in the browser (${(stat.size / 1048576).toFixed(1)} MB, limit 2 MB)`
		);
	}
	const buffer = await fs.readFile(abs);
	if (buffer.includes(0)) throw new FileError('File is binary and cannot be edited as text');
	return { content: buffer.toString('utf8'), size: stat.size, mtimeMs: stat.mtimeMs };
}

export async function writeTextFile(name: string, relPath: string, content: string): Promise<void> {
	if (!relPath) throw new FileError('Missing file path');
	const abs = resolveInstancePath(name, relPath);
	try {
		const stat = await fs.stat(abs);
		if (stat.isDirectory()) throw new FileError('Path is a directory');
	} catch (err) {
		if (err instanceof FileError) throw err;
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
	}
	await fs.mkdir(path.dirname(abs), { recursive: true });
	await fs.writeFile(abs, content, 'utf8');
}

export async function uploadFileStream(
	name: string,
	relPath: string,
	body: WebReadableStream<Uint8Array>
): Promise<number> {
	if (!relPath || relPath.endsWith('/')) throw new FileError('Missing file path');
	const abs = resolveInstancePath(name, relPath);
	await fs.mkdir(path.dirname(abs), { recursive: true });
	await pipeline(body, createWriteStream(abs));
	const stat = await fs.stat(abs);
	return stat.size;
}

export async function deleteEntry(name: string, relPath: string): Promise<void> {
	const root = instanceDir(name);
	const abs = resolveInstancePath(name, relPath);
	if (abs === root) throw new FileError('Cannot delete the server directory itself');
	if (!relPath) throw new FileError('Missing path');
	try {
		await fs.rm(abs, { recursive: true, force: false });
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new FileError('Path not found', 404);
		throw err;
	}
}

export async function makeDirectory(name: string, relPath: string): Promise<void> {
	if (!relPath) throw new FileError('Missing directory path');
	const abs = resolveInstancePath(name, relPath);
	try {
		await fs.access(abs);
		throw new FileError('Path already exists', 409);
	} catch (err) {
		if (err instanceof FileError) throw err;
	}
	await fs.mkdir(abs, { recursive: true });
}

export async function renameEntry(name: string, from: string, to: string): Promise<void> {
	const root = instanceDir(name);
	const absFrom = resolveInstancePath(name, from);
	const absTo = resolveInstancePath(name, to);
	if (absFrom === root || absTo === root) throw new FileError('Cannot rename the server directory itself');
	if (!from || !to) throw new FileError('Missing path');
	try {
		await fs.access(absTo);
		throw new FileError('Target already exists', 409);
	} catch (err) {
		if (err instanceof FileError) throw err;
	}
	await fs.mkdir(path.dirname(absTo), { recursive: true });
	await fs.rename(absFrom, absTo);
}

export async function openDownload(
	name: string,
	relPath: string
): Promise<{ stream: NodeJS.ReadableStream; size: number; filename: string }> {
	const abs = resolveInstancePath(name, relPath);
	let stat;
	try {
		stat = await fs.stat(abs);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new FileError('File not found', 404);
		throw err;
	}
	if (stat.isDirectory()) throw new FileError('Path is a directory');
	return { stream: createReadStream(abs), size: stat.size, filename: path.basename(abs) };
}
