import { json } from '@sveltejs/kit';
import { errorResponse } from '#lib/server/http.js';
import { getServerMetrics } from '#lib/server/metrics.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		return json(await getServerMetrics(params.name));
	} catch (err) {
		return errorResponse(err);
	}
};
