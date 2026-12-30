import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import { json } from '@sveltejs/kit';
import { backupFilePath } from '#lib/server/backups.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		await readInstance(params.name);
		const file = url.searchParams.get('file') ?? '';
		if (!file) return json({ error: 'Missing file' }, { status: 400 });
		const target = await backupFilePath(params.name, file);
		const stat = await fs.stat(target);
		return new Response(Readable.toWeb(createReadStream(target)) as unknown as BodyInit, {
			headers: {
				'content-type': 'application/gzip',
				'content-length': String(stat.size),
				'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file)}`
			}
		});
	} catch (err) {
		return errorResponse(err);
	}
};
