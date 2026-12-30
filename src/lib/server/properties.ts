import fs from 'node:fs/promises';
import path from 'node:path';

export function parseProperties(text: string): Record<string, string> {
	const props: Record<string, string> = {};
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#') || line.startsWith('!')) continue;
		const idx = line.indexOf('=');
		if (idx === -1) continue;
		props[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
	}
	return props;
}

export function serializeProperties(props: Record<string, string>): string {
	return (
		Object.keys(props)
			.sort()
			.map((key) => `${key}=${props[key]}`)
			.join('\n') + '\n'
	);
}

export async function readProperties(dir: string): Promise<Record<string, string>> {
	try {
		return parseProperties(await fs.readFile(path.join(dir, 'server.properties'), 'utf8'));
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
		throw err;
	}
}

export async function writeProperties(
	dir: string,
	properties: Record<string, string>
): Promise<Record<string, string>> {
	await fs.writeFile(path.join(dir, 'server.properties'), serializeProperties(properties));
	return properties;
}

export async function updateProperties(
	dir: string,
	patch: Record<string, string>
): Promise<Record<string, string>> {
	const next = { ...(await readProperties(dir)) };
	for (const [key, value] of Object.entries(patch)) next[key] = String(value);
	await fs.writeFile(path.join(dir, 'server.properties'), serializeProperties(next));
	return next;
}
