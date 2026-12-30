import { listInstances } from '#lib/server/instances.js';
import type { ServerSummary } from '#lib/types.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async () => {
	const instances = await listInstances();
	const servers: ServerSummary[] = instances.map((i) => ({
		name: i.name,
		displayName: i.config.displayName,
		accent: i.config.accent,
		loader: i.config.loader,
		mcVersion: i.config.mcVersion,
		autoStart: i.config.autoStart
	}));
	return { servers };
};
