import { json } from '@sveltejs/kit';
import { createInstance, InstanceError, listInstances } from '#lib/server/instances.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const instances = await listInstances();
	return json({ servers: instances.map((i) => ({ name: i.name, ...i.config })) });
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json()) as Record<string, unknown>;
		if (typeof body?.name !== 'string') {
			return json({ error: 'Missing server name' }, { status: 400 });
		}
		const instance = await createInstance({
			name: body.name,
			displayName: body.displayName as string | undefined,
			loader: body.loader as never,
			mcVersion: body.mcVersion as string | undefined,
			loaderVersion: body.loaderVersion as string | undefined,
			port: body.port as number | undefined,
			minMemoryMb: body.minMemoryMb as number | undefined,
			maxMemoryMb: body.maxMemoryMb as number | undefined,
			javaPath: body.javaPath as string | undefined,
			extraJvmArgs: body.extraJvmArgs as string[] | undefined,
			autoStart: body.autoStart as boolean | undefined,
			restart: body.restart as never,
			backups: body.backups as never,
			accent: body.accent as string | undefined
		});
		return json(instance, { status: 201 });
	} catch (err) {
		if (err instanceof InstanceError) return json({ error: err.message }, { status: err.status });
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to create server' },
			{ status: 500 }
		);
	}
};
