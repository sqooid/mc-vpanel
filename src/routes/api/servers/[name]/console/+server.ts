import { json } from '@sveltejs/kit';
import { getSnapshot, sendCommand } from '#lib/server/process.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	return json(getSnapshot(params.name));
};

export const POST: RequestHandler = async ({ params, request }) => {
	const body = (await request.json()) as { command?: string };
	if (typeof body.command !== 'string' || !body.command.trim()) {
		return json({ error: 'Missing command' }, { status: 400 });
	}
	if (!sendCommand(params.name, body.command.trim())) {
		return json({ error: 'Server is not running' }, { status: 409 });
	}
	return json({ ok: true });
};
