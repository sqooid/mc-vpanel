import { Readable } from 'node:stream';
import { json } from '@sveltejs/kit';
import { openDownload } from '#lib/server/files.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		await readInstance(params.name);
		const path = url.searchParams.get('path') ?? '';
		if (!path) return json({ error: 'Missing path' }, { status: 400 });
		const { stream, size, filename } = await openDownload(params.name, path);
		return new Response(Readable.toWeb(stream) as unknown as BodyInit, {
			headers: {
				'content-type': 'application/octet-stream',
				'content-length': String(size),
				'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
			}
		});
	} catch (err) {
		return errorResponse(err);
	}
};
