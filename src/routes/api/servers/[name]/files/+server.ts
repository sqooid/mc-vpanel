import { json } from '@sveltejs/kit';
import {
	deleteEntry,
	listDirectory,
	makeDirectory,
	renameEntry
} from '#lib/server/files.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		await readInstance(params.name);
		const path = url.searchParams.get('path') ?? '';
		return json({ path, entries: await listDirectory(params.name, path) });
	} catch (err) {
		return errorResponse(err);
	}
};

export const DELETE: RequestHandler = async ({ params, url }) => {
	try {
		await readInstance(params.name);
		await deleteEntry(params.name, url.searchParams.get('path') ?? '');
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json()) as {
			action?: string;
			path?: string;
			from?: string;
			to?: string;
		};
		if (body.action === 'mkdir') {
			await makeDirectory(params.name, body.path ?? '');
			return json({ ok: true }, { status: 201 });
		}
		if (body.action === 'rename') {
			if (typeof body.from !== 'string' || typeof body.to !== 'string') {
				return json({ error: 'Missing from/to' }, { status: 400 });
			}
			await renameEntry(params.name, body.from, body.to);
			return json({ ok: true });
		}
		return json({ error: 'Unknown action' }, { status: 400 });
	} catch (err) {
		return errorResponse(err);
	}
};
