import { json } from '@sveltejs/kit';
import { testOpenAiConnection } from '#lib/server/openai.js';
import { readSettings } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const stored = (await readSettings()).openai;
	const param = (value: unknown): string | undefined =>
		typeof value === 'string' ? value.trim() : undefined;
	const apiKey = param(body?.apiKey) || stored.apiKey;
	const result = await testOpenAiConnection({
		baseUrl: param(body?.baseUrl) ?? stored.baseUrl,
		model: param(body?.model) ?? stored.model,
		apiKey
	});
	return json(result, { status: result.ok ? 200 : 502 });
};
