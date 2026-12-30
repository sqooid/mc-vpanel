import { json } from '@sveltejs/kit';
import {
	createDefaultPanelUnit,
	getSystemdStatus,
	panelServiceAction,
	removePanelUnit,
	writePanelUnit
} from '#lib/server/systemd.js';
import type { RequestHandler } from './$types';

function errorResponse(err: unknown) {
	return json(
		{ error: err instanceof Error ? err.message : 'Unexpected error' },
		{ status: 500 }
	);
}

export const GET: RequestHandler = async () => {
	try {
		return json(await getSystemdStatus());
	} catch (err) {
		return errorResponse(err);
	}
};

export const PUT: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json()) as { content?: string };
		if (typeof body.content !== 'string') {
			return json({ error: 'Missing unit file content' }, { status: 400 });
		}
		await writePanelUnit(body.content);
		return json(await getSystemdStatus());
	} catch (err) {
		return errorResponse(err);
	}
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json()) as { action?: string };
		let result = { output: '', code: 0 };
		switch (body.action) {
			case 'start':
			case 'stop':
			case 'restart':
			case 'enable':
			case 'disable':
				result = await panelServiceAction(body.action);
				break;
			case 'create':
				await createDefaultPanelUnit();
				break;
			case 'remove':
				result = await removePanelUnit();
				break;
			default:
				return json({ error: 'Unknown action' }, { status: 400 });
		}
		const status = await getSystemdStatus();
		return json({ result, status }, { status: result.code === 0 ? 200 : 500 });
	} catch (err) {
		return errorResponse(err);
	}
};
