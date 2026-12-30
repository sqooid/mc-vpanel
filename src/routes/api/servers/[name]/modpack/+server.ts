import { json } from '@sveltejs/kit';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import { isModpackInstallActive, listExtraMods, startModpackInstall } from '#lib/server/modpack.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const extraMods = await listExtraMods(params.name);
		const { config } = await readInstance(params.name);
		return json({ modpack: config.modpack, active: isModpackInstallActive(params.name), extraMods });
	} catch (err) {
		return errorResponse(err);
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json()) as {
			action?: string;
			modId?: number;
			fileId?: number;
		};
		if (body.action !== 'install') {
			return json({ error: 'Unknown action' }, { status: 400 });
		}
		if (
			typeof body.modId !== 'number' ||
			typeof body.fileId !== 'number' ||
			!Number.isInteger(body.modId) ||
			!Number.isInteger(body.fileId)
		) {
			return json({ error: 'Missing modId/fileId' }, { status: 400 });
		}
		startModpackInstall(params.name, body.modId, body.fileId);
		return json({ ok: true, active: true }, { status: 202 });
	} catch (err) {
		return errorResponse(err);
	}
};
