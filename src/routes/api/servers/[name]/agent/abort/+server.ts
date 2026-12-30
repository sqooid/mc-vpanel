import { json } from '@sveltejs/kit';
import { abortAgent } from '#lib/server/agent.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params }) => {
	try {
		await readInstance(params.name);
		await abortAgent(params.name);
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};
