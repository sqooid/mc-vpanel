import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { json } from '@sveltejs/kit';
import { uploadFileStream } from '#lib/server/files.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import { manualModForFile, recordManualUpload } from '#lib/server/modpack.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, url, request }) => {
	try {
		await readInstance(params.name);
		const fileId = Number(url.searchParams.get('fileId'));
		if (!Number.isInteger(fileId)) return json({ error: 'Missing fileId' }, { status: 400 });
		const manual = await manualModForFile(params.name, fileId);
		if (!manual) return json({ error: 'No manual mod with that file id' }, { status: 404 });
		if (!request.body) return json({ error: 'Missing request body' }, { status: 400 });
		const size = await uploadFileStream(
			params.name,
			`mods/${manual.entry.fileName}`,
			request.body as unknown as WebReadableStream<Uint8Array>
		);
		const modpack = await recordManualUpload(params.name, fileId);
		return json({ ok: true, size, modpack }, { status: 201 });
	} catch (err) {
		return errorResponse(err);
	}
};
