import fs from 'node:fs';
import path from 'node:path';

// Load panel/.env ourselves so both `vite dev` and the built server pick up MC_SERVERS_DIR, JAVA_BIN, CURSEFORGE_API_KEY.
try {
	for (const rawLine of fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const idx = line.indexOf('=');
		if (idx === -1) continue;
		const key = line.slice(0, idx).trim();
		let value = line.slice(idx + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (key && !(key in process.env)) process.env[key] = value;
	}
} catch {
	// no .env file present
}

/** Root directory holding one subdirectory per server instance. */
export const SERVERS_DIR = path.resolve(process.env.MC_SERVERS_DIR || '../servers');

/** Per-instance panel configuration file, inside each instance directory. */
export const INSTANCE_CONFIG_FILE = 'panel.json';

/** Java executable, overridable with JAVA_BIN. */
export const JAVA_BIN = process.env.JAVA_BIN || 'java';
