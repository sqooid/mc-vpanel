import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SystemdStatus, SystemdUnitStatus } from '#lib/types.js';

export type { SystemdStatus, SystemdUnitStatus } from '#lib/types.js';

const execFileAsync = promisify(execFile);

export const PANEL_UNIT = 'mc-panel.service';

export interface SystemdResult {
	output: string;
	code: number;
}

function unitDir(): string {
	return path.join(os.homedir(), '.config', 'systemd', 'user');
}

function unitPath(): string {
	return path.join(unitDir(), PANEL_UNIT);
}

async function runSystemctl(args: string[]): Promise<SystemdResult> {
	try {
		const { stdout, stderr } = await execFileAsync('systemctl', ['--user', ...args], {
			timeout: 20_000
		});
		return { output: (stdout + stderr).trim(), code: 0 };
	} catch (err) {
		const failure = err as { stdout?: string; stderr?: string; code?: number | string; message?: string };
		return {
			output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`.trim() || failure.message || 'systemctl failed',
			code: typeof failure.code === 'number' ? failure.code : 1
		};
	}
}

async function fileExists(target: string): Promise<boolean> {
	try {
		await fs.access(target);
		return true;
	} catch {
		return false;
	}
}

export function defaultPanelUnit(): string {
	const home = os.homedir();
	const panelDir = process.cwd();
	const bunBin = path.join(home, '.bun', 'bin', 'bun');
	const javaBin = path.join(home, '.local', 'bin', 'java');
	const pathEntries = [`${home}/.local/bin`, `${home}/.bun/bin`, '/usr/local/bin', '/usr/bin'];
	const lines = [
		'[Unit]',
		'Description=MC Panel — Minecraft server manager',
		'After=network-online.target',
		'Wants=network-online.target',
		'',
		'[Service]',
		'Type=simple',
		`WorkingDirectory=${panelDir}`,
		'Environment=PORT=3000',
		'Environment=HOST=127.0.0.1',
		`Environment=PATH=${pathEntries.join(':')}`
	];
	if (javaBin && javaBin.length > 0) lines.push(`Environment=JAVA_BIN=${javaBin}`);
	lines.push(
		`ExecStart=${bunBin} run start`,
		'Restart=on-failure',
		'RestartSec=5',
		'',
		'[Install]',
		'WantedBy=default.target',
		''
	);
	return lines.join('\n');
}

export async function getSystemdStatus(): Promise<SystemdStatus> {
	const defaultContent = defaultPanelUnit();
	const probe = await runSystemctl(['show-environment']);
	const available = probe.code === 0;
	const content = (await fileExists(unitPath()))
		? await fs.readFile(unitPath(), 'utf8')
		: null;
	const unit: SystemdUnitStatus = {
		exists: content !== null,
		fragmentPath: null,
		loadState: 'not-found',
		activeState: 'inactive',
		subState: 'dead',
		unitFileState: 'not-found',
		mainPid: null
	};
	let linger: boolean | null = null;
	if (available) {
		const show = await runSystemctl([
			'show',
			PANEL_UNIT,
			'--property=FragmentPath,LoadState,ActiveState,SubState,UnitFileState,MainPID'
		]);
		for (const line of show.output.split('\n')) {
			const idx = line.indexOf('=');
			if (idx === -1) continue;
			const key = line.slice(0, idx);
			const value = line.slice(idx + 1);
			if (key === 'FragmentPath') unit.fragmentPath = value || null;
			if (key === 'LoadState') unit.loadState = value;
			if (key === 'ActiveState') unit.activeState = value;
			if (key === 'SubState') unit.subState = value;
			if (key === 'UnitFileState' && value) unit.unitFileState = value;
			if (key === 'MainPID') unit.mainPid = Number(value) || null;
		}
		try {
			const { stdout } = await execFileAsync(
				'loginctl',
				['show-user', os.userInfo().username, '--property=Linger'],
				{ timeout: 10_000 }
			);
			linger = stdout.trim().endsWith('yes');
		} catch {
			linger = null;
		}
	}
	return {
		available,
		linger,
		unit,
		content,
		defaultContent,
		error: available ? undefined : probe.output
	};
}

export async function writePanelUnit(content: string): Promise<void> {
	const trimmed = content.trim();
	if (!trimmed) throw new Error('Unit file content is empty');
	if (trimmed.length > 64_000) throw new Error('Unit file content is too large');
	if (!trimmed.includes('[Service]')) throw new Error('Unit file must contain a [Service] section');
	await fs.mkdir(unitDir(), { recursive: true });
	await fs.writeFile(unitPath(), trimmed + '\n', 'utf8');
	await runSystemctl(['daemon-reload']);
}

export async function createDefaultPanelUnit(): Promise<void> {
	await writePanelUnit(defaultPanelUnit());
}

export async function removePanelUnit(): Promise<SystemdResult> {
	await runSystemctl(['disable', '--now', PANEL_UNIT]);
	const result = await runSystemctl(['daemon-reload']);
	await fs.rm(unitPath(), { force: true });
	return result;
}

export async function panelServiceAction(
	action: 'start' | 'stop' | 'restart' | 'enable' | 'disable'
): Promise<SystemdResult> {
	const args =
		action === 'enable' || action === 'disable'
			? [action, '--now', PANEL_UNIT]
			: [action, PANEL_UNIT];
	return runSystemctl(args);
}
