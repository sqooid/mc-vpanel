import { error } from '@sveltejs/kit';
import { InstanceError, readInstance } from '#lib/server/instances.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	try {
		const instance = await readInstance(params.name);
		return { instance };
	} catch (err) {
		if (err instanceof InstanceError) error(err.status, err.message);
		throw err;
	}
};
