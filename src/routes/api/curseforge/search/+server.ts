import { json } from '@sveltejs/kit';
import { CurseForgeError, searchModpacks } from '#lib/server/curseforge.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	try {
		const query = url.searchParams.get('q') ?? '';
		const index = Number(url.searchParams.get('index') ?? '0') || 0;
		const result = await searchModpacks(query, index);
		return json(result);
	} catch (err) {
		if (err instanceof CurseForgeError) {
			return json({ error: err.message }, { status: err.status });
		}
		return json(
			{ error: err instanceof Error ? err.message : 'CurseForge search failed' },
			{ status: 500 }
		);
	}
};
