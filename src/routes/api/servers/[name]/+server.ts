import { json } from '@sveltejs/kit';
import { disposeAgent } from '#lib/server/agent.js';
import { isValidCron, syncBackupScheduler } from '#lib/server/backups.js';
import { deleteInstance, InstanceError, readInstance, updateInstance } from '#lib/server/instances.js';
import { forgetRuntime } from '#lib/server/process.js';
import type { ServerConfig } from '#lib/types.js';
import type { RequestHandler } from './$types';

function errorResponse(err: unknown) {
	if (err instanceof InstanceError) return json({ error: err.message }, { status: err.status });
	return json(
		{ error: err instanceof Error ? err.message : 'Unexpected error' },
		{ status: 500 }
	);
}

export const GET: RequestHandler = async ({ params }) => {
	try {
		return json(await readInstance(params.name));
	} catch (err) {
		return errorResponse(err);
	}
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	try {
		const patch = (await request.json()) as Partial<ServerConfig>;
		const cron = patch.backups?.cron;
		if (typeof cron === 'string' && cron.trim() && !isValidCron(cron.trim())) {
			return json({ error: `Invalid cron expression: ${cron}` }, { status: 400 });
		}
		const updated = await updateInstance(params.name, patch);
		await syncBackupScheduler();
		return json(updated);
	} catch (err) {
		return errorResponse(err);
	}
};

export const DELETE: RequestHandler = async ({ params, url }) => {
	try {
		if (url.searchParams.get('confirm') !== params.name) {
			return json({ error: 'Pass ?confirm=<name> to delete a server' }, { status: 400 });
		}
		await disposeAgent(params.name);
		await forgetRuntime(params.name);
		await deleteInstance(params.name);
		await syncBackupScheduler();
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
};
