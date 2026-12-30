import { error } from '@sveltejs/kit';
import { InstanceError, readInstance } from '#lib/server/instances.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ params }) => {
	try {
		return { instance: await readInstance(params.name) };
	} catch (err) {
		if (err instanceof InstanceError) error(err.status, err.message);
		throw err;
	}
};
