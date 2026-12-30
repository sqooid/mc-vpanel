import { json } from '@sveltejs/kit';
import { instanceDir, InstanceError, readInstance } from '#lib/server/instances.js';
import { readProperties, updateProperties } from '#lib/server/properties.js';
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
		await readInstance(params.name);
		return json({ properties: await readProperties(instanceDir(params.name)) });
	} catch (err) {
		return errorResponse(err);
	}
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	try {
		await readInstance(params.name);
		const body = (await request.json()) as Record<string, unknown>;
		if (!body || typeof body !== 'object' || Array.isArray(body)) {
			return json({ error: 'Expected an object of property values' }, { status: 400 });
		}
		const patch: Record<string, string> = {};
		for (const [key, value] of Object.entries(body)) {
			if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
				patch[key] = String(value);
			}
		}
		const properties = await updateProperties(instanceDir(params.name), patch);
		return json({ properties });
	} catch (err) {
		return errorResponse(err);
	}
};
