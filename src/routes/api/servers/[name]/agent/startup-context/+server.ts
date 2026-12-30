import { json } from '@sveltejs/kit';
import { getStartupDiagnostics } from '#lib/server/agent-diagnostics.js';
import { errorResponse } from '#lib/server/http.js';
import { readInstance } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		await readInstance(params.name);
		return json(await getStartupDiagnostics(params.name));
	} catch (err) {
		return errorResponse(err);
	}
};
