export interface AccentPreset {
	name: string;
	hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
	{ name: 'Emerald', hex: '#10b981' },
	{ name: 'Teal', hex: '#14b8a6' },
	{ name: 'Sky', hex: '#0ea5e9' },
	{ name: 'Indigo', hex: '#6366f1' },
	{ name: 'Violet', hex: '#8b5cf6' },
	{ name: 'Fuchsia', hex: '#d946ef' },
	{ name: 'Rose', hex: '#f43f5e' },
	{ name: 'Amber', hex: '#f59e0b' },
	{ name: 'Lime', hex: '#84cc16' },
	{ name: 'Slate', hex: '#64748b' }
];

export const DEFAULT_ACCENT = '#10b981';

export function normalizeHex(input: unknown): string | null {
	if (typeof input !== 'string') return null;
	const match = /^#?([0-9a-f]{6})$/i.exec(input.trim());
	return match ? `#${match[1].toLowerCase()}` : null;
}

function luminance(hex: string): number {
	const channels = [1, 3, 5]
		.map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
		.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function accentForeground(hex: string): string {
	return luminance(hex) > 0.4 ? '#09090b' : '#fafafa';
}

const ACCENT_VARS = ['--primary', '--primary-foreground', '--ring', '--sidebar-primary', '--sidebar-primary-foreground'] as const;

export function accentVariables(hex: string): Record<(typeof ACCENT_VARS)[number], string> {
	const fg = accentForeground(hex);
	return {
		'--primary': hex,
		'--primary-foreground': fg,
		'--ring': hex,
		'--sidebar-primary': hex,
		'--sidebar-primary-foreground': fg
	};
}

/** Apply (or clear, with null) the per-server accent on the document root. */
export function applyAccent(hex: string | null): void {
	const root = document.documentElement;
	if (!hex) {
		for (const key of ACCENT_VARS) root.style.removeProperty(key);
		return;
	}
	const vars = accentVariables(hex);
	for (const key of ACCENT_VARS) root.style.setProperty(key, vars[key]);
}
