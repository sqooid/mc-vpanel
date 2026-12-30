import { json } from '@sveltejs/kit';
import { getSnapshot } from '#lib/server/process.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	return json(getSnapshot(params.name, false));
};
