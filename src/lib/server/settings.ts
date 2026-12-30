import fs from 'node:fs/promises';
import path from 'node:path';
import type { GlobalSettings, OpenAiSettings, PublicGlobalSettings } from '#lib/types.js';

const SETTINGS_FILE = path.resolve(
	process.env.MC_PANEL_SETTINGS_FILE || path.join(process.cwd(), 'panel-settings.json')
);

const DEFAULT_SETTINGS: GlobalSettings = {
	metricsRefreshSeconds: 3,
	openai: { baseUrl: '', apiKey: '', model: '' }
};

function clampRefresh(value: unknown, fallback: number): number {
	const n = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(60, Math.max(1, Math.round(n)));
}

function normalizeOpenAi(raw: unknown): OpenAiSettings {
	const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
	return {
		baseUrl: str(r.baseUrl),
		apiKey: str(r.apiKey),
		model: str(r.model)
	};
}

function normalizeSettings(raw: unknown): GlobalSettings {
	const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	return {
		metricsRefreshSeconds: clampRefresh(
			r.metricsRefreshSeconds,
			DEFAULT_SETTINGS.metricsRefreshSeconds
		),
		openai: normalizeOpenAi(r.openai)
	};
}

export async function readSettings(): Promise<GlobalSettings> {
	try {
		const raw = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
		return normalizeSettings(raw);
	} catch {
		return normalizeSettings(null);
	}
}

export interface GlobalSettingsPatch {
	metricsRefreshSeconds?: number;
	openai?: Partial<OpenAiSettings>;
}

export async function updateSettings(patch: GlobalSettingsPatch): Promise<GlobalSettings> {
	const current = await readSettings();
	const next: GlobalSettings = {
		metricsRefreshSeconds:
			patch.metricsRefreshSeconds !== undefined
				? clampRefresh(patch.metricsRefreshSeconds, current.metricsRefreshSeconds)
				: current.metricsRefreshSeconds,
		openai: {
			baseUrl:
				patch.openai?.baseUrl !== undefined
					? patch.openai.baseUrl.trim()
					: current.openai.baseUrl,
			apiKey:
				patch.openai?.apiKey !== undefined ? patch.openai.apiKey.trim() : current.openai.apiKey,
			model: patch.openai?.model !== undefined ? patch.openai.model.trim() : current.openai.model
		}
	};
	const tmp = `${SETTINGS_FILE}.tmp`;
	await fs.writeFile(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
	await fs.rename(tmp, SETTINGS_FILE);
	return next;
}

export function publicSettings(settings: GlobalSettings): PublicGlobalSettings {
	return {
		metricsRefreshSeconds: settings.metricsRefreshSeconds,
		openai: {
			baseUrl: settings.openai.baseUrl,
			model: settings.openai.model,
			hasApiKey: settings.openai.apiKey.length > 0
		}
	};
}
