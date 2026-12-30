import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { json } from '@sveltejs/kit';
import { uploadFileStream } from '#lib/server/files.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, url, request }) => {
	try {
		await readInstance(params.name);
		const path = url.searchParams.get('path') ?? '';
		if (!path) return json({ error: 'Missing path' }, { status: 400 });
		if (!request.body) return json({ error: 'Missing request body' }, { status: 400 });
		const size = await uploadFileStream(
			params.name,
			path,
			request.body as unknown as WebReadableStream<Uint8Array>
		);
		return json({ ok: true, path, size }, { status: 201 });
	} catch (err) {
		return errorResponse(err);
	}
};
