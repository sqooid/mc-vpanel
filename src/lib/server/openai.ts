import type { OpenAiSettings } from '#lib/types.js';

export interface OpenAiTestResult {
	ok: boolean;
	models?: string[];
	error?: string;
}

function endpoint(baseUrl: string, suffix: string): string {
	return `${baseUrl.replace(/\/+$/, '')}/${suffix.replace(/^\/+/, '')}`;
}

function authHeaders(settings: OpenAiSettings, extra: Record<string, string> = {}) {
	const headers: Record<string, string> = { ...extra };
	if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
	return headers;
}

function errorDetail(status: number, body: string): string {
	const trimmed = body.trim().slice(0, 200);
	return trimmed ? `HTTP ${status}: ${trimmed}` : `HTTP ${status}`;
}

/**
 * Check an OpenAI-compatible endpoint. Tries GET /models first, then a minimal
 * /chat/completions request (some local servers only implement chat).
 */
export async function testOpenAiConnection(settings: OpenAiSettings): Promise<OpenAiTestResult> {
	if (!settings.baseUrl) return { ok: false, error: 'Base URL is required' };
	let base: URL;
	try {
		base = new URL(settings.baseUrl);
	} catch {
		return { ok: false, error: 'Base URL is not a valid URL' };
	}
	if (base.protocol !== 'http:' && base.protocol !== 'https:') {
		return { ok: false, error: 'Base URL must use http or https' };
	}

	let modelsError = '';
	try {
		const res = await fetch(endpoint(settings.baseUrl, 'models'), {
			headers: authHeaders(settings, { Accept: 'application/json' }),
			signal: AbortSignal.timeout(10_000)
		});
		if (res.ok) {
			const body = (await res.json()) as { data?: { id?: unknown }[] };
			const models = Array.isArray(body.data)
				? body.data
						.map((item) => item.id)
						.filter((id): id is string => typeof id === 'string')
				: [];
			return { ok: true, models: models.slice(0, 50) };
		}
		modelsError = errorDetail(res.status, await res.text().catch(() => ''));
	} catch (err) {
		modelsError = err instanceof Error ? err.message : String(err);
	}

	if (!settings.model) return { ok: false, error: `Models request failed: ${modelsError}` };

	try {
		const res = await fetch(endpoint(settings.baseUrl, 'chat/completions'), {
			method: 'POST',
			headers: authHeaders(settings, { 'content-type': 'application/json' }),
			body: JSON.stringify({
				model: settings.model,
				messages: [{ role: 'user', content: 'ping' }],
				max_tokens: 1
			}),
			signal: AbortSignal.timeout(15_000)
		});
		if (res.ok) {
			const body = (await res.json()) as {
				model?: string;
				choices?: { message?: { content?: string } }[];
			};
			return {
				ok: true,
				models: body.model ? [body.model] : []
			};
		}
		const detail = errorDetail(res.status, await res.text().catch(() => ''));
		return { ok: false, error: `Models failed (${modelsError}); chat failed (${detail})` };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return { ok: false, error: `Models failed (${modelsError}); chat failed (${message})` };
	}
}
