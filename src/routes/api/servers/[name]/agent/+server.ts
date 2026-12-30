import { json } from '@sveltejs/kit';
import { getAgentSnapshot, resetAgent, startAgentPrompt } from '#lib/server/agent.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import { readSettings } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		await readInstance(params.name);
		const settings = await readSettings();
		return json(getAgentSnapshot(params.name, settings));
	} catch (err) {
		return errorResponse(err);
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!body || typeof body !== 'object' || typeof body.message !== 'string') {
			return json({ error: 'Missing message' }, { status: 400 });
		}
		const result = await startAgentPrompt(params.name, {
			message: body.message,
			context: body.context
		});
		if ('error' in result) return json({ error: result.error }, { status: result.status });
		return json({ ok: true }, { status: 202 });
	} catch (err) {
		return errorResponse(err);
	}
};

export const DELETE: RequestHandler = async ({ params }) => {
	try {
		await readInstance(params.name);
		await resetAgent(params.name);
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};
