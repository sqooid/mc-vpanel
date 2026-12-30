import { json } from '@sveltejs/kit';
import { InstanceError, readInstance } from '#lib/server/instances.js';
import {
	getSnapshot,
	killServer,
	restartServer,
	startServer,
	stopServer
} from '#lib/server/process.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
	} catch (err) {
		if (err instanceof InstanceError) return json({ error: err.message }, { status: err.status });
		throw err;
	}
	const body = (await request.json()) as { action?: string };
	switch (body.action) {
		case 'start':
			void startServer(params.name);
			break;
		case 'stop':
			void stopServer(params.name);
			break;
		case 'restart':
			void restartServer(params.name);
			break;
		case 'kill':
			void killServer(params.name);
			break;
		default:
			return json({ error: 'Unknown action' }, { status: 400 });
	}
	return json(getSnapshot(params.name, false), { status: 202 });
};
