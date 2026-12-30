import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { json } from '@sveltejs/kit';
import { uploadFileStream } from '#lib/server/files.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import { recordManualUpload } from '#lib/server/modpack.js';
import type { RequestHandler } from './$types';

const MOD_FILE_RE = /^[^\\/]+\.(jar|zip)$/i;

export const POST: RequestHandler = async ({ params, url, request }) => {
	try {
		await readInstance(params.name);
		const fileName = (url.searchParams.get('filename') ?? '').trim();
		if (
			!fileName ||
			!MOD_FILE_RE.test(fileName) ||
			fileName.includes('..') ||
			fileName.startsWith('.')
		) {
			return json({ error: 'Provide a .jar or .zip file name without a path' }, { status: 400 });
		}
		if (!request.body) return json({ error: 'Missing request body' }, { status: 400 });
		const size = await uploadFileStream(
			params.name,
			`mods/${fileName}`,
			request.body as unknown as WebReadableStream<Uint8Array>
		);
		const { modpack, matched } = await recordManualUpload(params.name, fileName);
		return json({ ok: true, size, fileName, matched, modpack }, { status: 201 });
	} catch (err) {
		return errorResponse(err);
	}
};
