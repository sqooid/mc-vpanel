import { json } from '@sveltejs/kit';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import { deleteExtraMod, listExtraMods, toggleExtraMod } from '#lib/server/modpack.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		await readInstance(params.name);
		return json({ extraMods: await listExtraMods(params.name) });
	} catch (err) {
		return errorResponse(err);
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json()) as { action?: string; file?: string };
		if (typeof body.file !== 'string' || !body.file) {
			return json({ error: 'Missing file' }, { status: 400 });
		}
		if (body.action === 'toggle') {
			await toggleExtraMod(params.name, body.file);
		} else if (body.action === 'delete') {
			await deleteExtraMod(params.name, body.file);
		} else {
			return json({ error: 'Unknown action' }, { status: 400 });
		}
		return json({ ok: true, extraMods: await listExtraMods(params.name) });
	} catch (err) {
		return errorResponse(err);
	}
};
