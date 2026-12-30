import { json } from '@sveltejs/kit';
import { createBackup, deleteBackup, listBackups } from '#lib/server/backups.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const { config } = await readInstance(params.name);
		return json({ backups: await listBackups(params.name), config: config.backups });
	} catch (err) {
		return errorResponse(err);
	}
};

export const POST: RequestHandler = async ({ params }) => {
	try {
		await readInstance(params.name);
		const backup = await createBackup(params.name, 'manual');
		return json({ backup }, { status: 201 });
	} catch (err) {
		return errorResponse(err);
	}
};

export const DELETE: RequestHandler = async ({ params, url }) => {
	try {
		await readInstance(params.name);
		const file = url.searchParams.get('file') ?? '';
		if (!file) return json({ error: 'Missing file' }, { status: 400 });
		await deleteBackup(params.name, file);
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};
