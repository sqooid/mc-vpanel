import { json } from '@sveltejs/kit';
import { CurseForgeError, listModpackFiles } from '#lib/server/curseforge.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		const modId = Number(params.id);
		if (!Number.isInteger(modId) || modId <= 0) {
			return json({ error: 'Invalid mod id' }, { status: 400 });
		}
		const index = Number(url.searchParams.get('index') ?? '0') || 0;
		return json(await listModpackFiles(modId, index));
	} catch (err) {
		if (err instanceof CurseForgeError) {
			return json({ error: err.message }, { status: err.status });
		}
		return json(
			{ error: err instanceof Error ? err.message : 'CurseForge request failed' },
			{ status: 500 }
		);
	}
};
