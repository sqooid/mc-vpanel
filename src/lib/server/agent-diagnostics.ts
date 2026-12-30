import fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentContextItem, StartupFailure } from '#lib/types.js';
import { instanceDir } from './instances.js';
import { getSnapshot } from './process.js';

export interface StartupDiagnostics {
	failure: StartupFailure | null;
	items: AgentContextItem[];
}

async function latestCrashReport(
	dir: string,
	failureAt: string | null
): Promise<{ file: string; text: string } | null> {
	let entries;
	try {
		entries = await fs.readdir(path.join(dir, 'crash-reports'));
	} catch {
		return null;
	}
	const candidates: { file: string; mtimeMs: number }[] = [];
	for (const file of entries) {
		if (!file.endsWith('.txt')) continue;
		try {
			const stat = await fs.stat(path.join(dir, 'crash-reports', file));
			candidates.push({ file, mtimeMs: stat.mtimeMs });
		} catch {
			// vanished
		}
	}
	candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
	const latest = candidates[0];
	if (!latest) return null;
	// Only attach reports written around the recorded failure.
	if (failureAt) {
		const failureMs = Date.parse(failureAt);
		if (Number.isFinite(failureMs) && latest.mtimeMs < failureMs - 120_000) return null;
	}
	try {
		const handle = await fs.open(path.join(dir, 'crash-reports', latest.file), 'r');
		try {
			const stat = await handle.stat();
			const length = Math.min(stat.size, 8000);
			const buffer = Buffer.alloc(length);
			await handle.read(buffer, 0, length, 0);
			const text = buffer.toString('utf8');
			const cut = text.lastIndexOf('\n');
			return {
				file: latest.file,
				text: stat.size > length ? `${text.slice(0, cut > 0 ? cut : length)}\n… [truncated]` : text
			};
		} finally {
			await handle.close();
		}
	} catch {
		return null;
	}
}

async function latestLogTail(dir: string): Promise<string> {
	try {
		const file = path.join(dir, 'logs/latest.log');
		const handle = await fs.open(file, 'r');
		try {
			const stat = await handle.stat();
			const length = Math.min(stat.size, 60_000);
			const buffer = Buffer.alloc(length);
			await handle.read(buffer, 0, length, stat.size - length);
			const lines = buffer.toString('utf8').split(/\r?\n/);
			if (length < stat.size) lines.shift();
			return lines.slice(-120).join('\n');
		} finally {
			await handle.close();
		}
	} catch {
		return '';
	}
}

function truncate(text: string, max: number): string {
	if (text.length <= max) return text;
	return `${text.slice(0, max)}\n… [truncated ${text.length - max} chars]`;
}

export async function getStartupDiagnostics(name: string): Promise<StartupDiagnostics> {
	const dir = instanceDir(name);
	const snapshot = getSnapshot(name, true);
	const logs = snapshot.logs;
	const failure = snapshot.startupFailure ?? null;

	let startIndex = -1;
	for (let i = logs.length - 1; i >= 0; i--) {
		const line = logs[i];
		if (line.source === 'system' && /^(Auto-)?starting /i.test(line.line)) {
			startIndex = i;
			break;
		}
	}
	const runLogs = logs.slice(startIndex >= 0 ? startIndex : Math.max(0, logs.length - 250));
	const capped = runLogs.slice(-300);
	let consoleText = capped
		.map((line) => `${line.source === 'system' ? '[panel] ' : ''}${line.line}`)
		.join('\n');
	if (!consoleText.trim()) consoleText = await latestLogTail(dir);

	const crash = failure ? await latestCrashReport(dir, failure.at) : null;
	const sections: string[] = [];
	sections.push(`Server: ${name}`);
	sections.push(
		`Status: ${snapshot.status}; pid: ${snapshot.pid ?? 'none'}; exitCode: ${
			snapshot.exitCode ?? 'none'
		}; restarts: ${snapshot.restarts}`
	);
	if (snapshot.startedAt) sections.push(`Last start: ${snapshot.startedAt}`);
	if (snapshot.stoppedAt) sections.push(`Last stop/exit: ${snapshot.stoppedAt}`);
	if (failure) {
		sections.push(`Startup failure: ${failure.reason} (at ${failure.at})`);
	} else {
		sections.push('No startup failure recorded in the current panel runtime.');
	}
	if (snapshot.restartAt) {
		const seconds = Math.max(0, Math.round((snapshot.restartAt - Date.now()) / 1000));
		sections.push(`Auto-restart scheduled in ${seconds}s`);
	}
	sections.push(
		`Console output (${capped.length} of ${runLogs.length} lines from the latest run):\n${
			truncate(consoleText, 30_000) || '(no console output captured)'
		}`
	);
	if (crash) sections.push(`Latest crash report (${crash.file}, excerpt):\n${crash.text}`);

	const items: AgentContextItem[] = [];
	if (failure || capped.length > 0 || crash) {
		items.push({
			kind: 'startup-failure',
			label: 'Startup failure & logs',
			text: truncate(sections.join('\n\n'), 36_000)
		});
	}
	return { failure, items };
}
