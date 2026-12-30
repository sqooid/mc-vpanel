import { json } from '@sveltejs/kit';
import { readTextFile, writeTextFile } from '#lib/server/files.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		await readInstance(params.name);
		const path = url.searchParams.get('path') ?? '';
		if (!path) return json({ error: 'Missing path' }, { status: 400 });
		const file = await readTextFile(params.name, path);
		return json({ path, ...file });
	} catch (err) {
		return errorResponse(err);
	}
};

export const PUT: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json()) as { path?: string; content?: string };
		if (typeof body.path !== 'string' || !body.path) {
			return json({ error: 'Missing path' }, { status: 400 });
		}
		if (typeof body.content !== 'string') {
			return json({ error: 'Missing content' }, { status: 400 });
		}
		await writeTextFile(params.name, body.path, body.content);
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};
