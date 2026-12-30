import { json } from '@sveltejs/kit';
import { publicSettings, readSettings, updateSettings } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	return json(publicSettings(await readSettings()));
};

export const PATCH: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body !== 'object') {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	const patch: {
		metricsRefreshSeconds?: number;
		openai?: { baseUrl?: string; model?: string; apiKey?: string };
	} = {};

	if (body.metricsRefreshSeconds !== undefined) {
		const seconds = Number(body.metricsRefreshSeconds);
		if (!Number.isFinite(seconds)) {
			return json({ error: 'metricsRefreshSeconds must be a number' }, { status: 400 });
		}
		patch.metricsRefreshSeconds = seconds;
	}

	if (body.openai !== undefined) {
		if (!body.openai || typeof body.openai !== 'object') {
			return json({ error: 'openai must be an object' }, { status: 400 });
		}
		const openai = body.openai as Record<string, unknown>;
		const next: { baseUrl?: string; model?: string; apiKey?: string } = {};
		if (openai.baseUrl !== undefined) {
			if (typeof openai.baseUrl !== 'string') {
				return json({ error: 'baseUrl must be a string' }, { status: 400 });
			}
			const trimmed = openai.baseUrl.trim();
			if (trimmed) {
				try {
					const url = new URL(trimmed);
					if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
				} catch {
					return json({ error: 'Base URL must be a valid http(s) URL' }, { status: 400 });
				}
			}
			next.baseUrl = trimmed;
		}
		if (openai.model !== undefined) {
			if (typeof openai.model !== 'string') {
				return json({ error: 'model must be a string' }, { status: 400 });
			}
			next.model = openai.model;
		}
		if (openai.apiKey !== undefined) {
			if (typeof openai.apiKey !== 'string') {
				return json({ error: 'apiKey must be a string' }, { status: 400 });
			}
			next.apiKey = openai.apiKey;
		}
		if (Object.keys(next).length > 0) patch.openai = next;
	}

	const settings = await updateSettings(patch);
	return json(publicSettings(settings));
};
