import { json } from '@sveltejs/kit';
import { resolveAgentApproval } from '#lib/server/agent.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!body || typeof body.id !== 'string' || typeof body.approve !== 'boolean') {
			return json({ error: 'Expected { id, approve }' }, { status: 400 });
		}
		const resolved = resolveAgentApproval(params.name, body.id, body.approve);
		if (!resolved) return json({ error: 'Approval request is no longer pending' }, { status: 404 });
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};
