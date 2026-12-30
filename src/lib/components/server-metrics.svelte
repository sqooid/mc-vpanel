<script lang="ts">
	import { onMount } from 'svelte';
	import { registerAgentContext } from '#lib/agent-context.svelte.js';
	import type { ServerMetrics } from '#lib/types.js';

	let { name }: { name: string } = $props();
	let metrics = $state<ServerMetrics | null>(null);
	let failing = $state(false);

	async function refresh() {
		try {
			const res = await fetch(`/api/servers/${encodeURIComponent(name)}/metrics`);
			if (!res.ok) throw new Error('Request failed');
			metrics = (await res.json()) as ServerMetrics;
			failing = false;
		} catch {
			failing = true;
		}
	}

	onMount(() =>
		registerAgentContext({
			id: 'metrics',
			label: 'Metrics',
			get: () =>
				metrics
					? { kind: 'metrics', label: 'Server metrics', text: JSON.stringify(metrics) }
					: null
		})
	);

	onMount(() => {
		let timer: number | null = null;
		let disposed = false;
		const startPolling = (seconds: number) => {
			if (disposed) return;
			if (timer) window.clearInterval(timer);
			timer = window.setInterval(() => void refresh(), Math.min(60, Math.max(1, seconds)) * 1000);
		};
		void refresh();
		startPolling(3);
		void fetch('/api/settings')
			.then((res) => (res.ok ? res.json() : null))
			.then((settings) => {
				if (settings && typeof settings.metricsRefreshSeconds === 'number') {
					startPolling(settings.metricsRefreshSeconds);
				}
			})
			.catch(() => {});
		return () => {
			disposed = true;
			if (timer) window.clearInterval(timer);
		};
	});

	function formatBytes(bytes: number | null): string {
		if (bytes === null || !Number.isFinite(bytes)) return '—';
		const units = ['B', 'KB', 'MB', 'GB', 'TB'];
		let value = bytes;
		let index = 0;
		while (value >= 1024 && index < units.length - 1) {
			value /= 1024;
			index += 1;
		}
		const digits = index === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
		return `${value.toFixed(digits)} ${units[index]}`;
	}

	function formatDuration(ms: number | null): string {
		if (ms === null || !Number.isFinite(ms)) return '—';
		if (ms < 1000) return `${Math.round(ms)} ms`;
		const seconds = ms / 1000;
		if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
		const minutes = Math.floor(seconds / 60);
		const remSeconds = Math.round(seconds % 60);
		if (minutes < 60) return `${minutes}m ${remSeconds}s`;
		const hours = Math.floor(minutes / 60);
		return `${hours}h ${minutes % 60}m`;
	}

	function formatTime(iso: string | null): string {
		return iso ? new Date(iso).toLocaleTimeString() : '—';
	}

	const cpuText = $derived(
		metrics && metrics.cpuPercent !== null && metrics.status === 'running'
			? `${metrics.cpuPercent.toFixed(1)}%`
			: '—'
	);
	const ramText = $derived(metrics ? formatBytes(metrics.memoryBytes) : '—');
	const ramSub = $derived(
		metrics && metrics.memoryLimitBytes > 0
			? `RSS · Xmx ${formatBytes(metrics.memoryLimitBytes)}`
			: 'RSS'
	);
	const storageText = $derived(metrics ? formatBytes(metrics.storageBytes) : '—');
	const storageSub = $derived(
		metrics && metrics.diskFreeBytes !== null
			? `${formatBytes(metrics.diskFreeBytes)} disk free`
			: 'instance directory'
	);
	const startupText = $derived(metrics ? formatDuration(metrics.startupMs) : '—');
	const startupSub = $derived(metrics ? `started ${formatTime(metrics.startedAt)}` : 'last start');
	const stopText = $derived(metrics ? formatDuration(metrics.stopMs) : '—');
	const stopSub = $derived(metrics ? `stopped ${formatTime(metrics.stoppedAt)}` : 'last stop');
	const cpuSub = $derived(
		metrics?.uptimeMs != null
			? `up ${formatDuration(metrics.uptimeMs)}`
			: metrics?.pid
				? `pid ${metrics.pid}`
				: 'not running'
	);
</script>

<div
	class="grid grid-cols-2 gap-3 rounded-lg border px-4 py-3 sm:grid-cols-3 lg:grid-cols-5"
	title={failing ? 'Metrics temporarily unavailable' : undefined}
>
	<div class="min-w-0">
		<div class="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">CPU</div>
		<div class="font-mono text-sm font-medium tabular-nums">{cpuText}</div>
		<div class="text-muted-foreground truncate text-[11px]">{cpuSub}</div>
	</div>
	<div class="min-w-0">
		<div class="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">RAM</div>
		<div class="font-mono text-sm font-medium tabular-nums">{ramText}</div>
		<div class="text-muted-foreground truncate text-[11px]">{ramSub}</div>
	</div>
	<div class="min-w-0">
		<div class="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
			Storage
		</div>
		<div class="font-mono text-sm font-medium tabular-nums">{storageText}</div>
		<div class="text-muted-foreground truncate text-[11px]">{storageSub}</div>
	</div>
	<div class="min-w-0">
		<div class="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
			Startup
		</div>
		<div class="font-mono text-sm font-medium tabular-nums">{startupText}</div>
		<div class="text-muted-foreground truncate text-[11px]">{startupSub}</div>
	</div>
	<div class="min-w-0">
		<div class="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">Stop</div>
		<div class="font-mono text-sm font-medium tabular-nums">{stopText}</div>
		<div class="text-muted-foreground truncate text-[11px]">{stopSub}</div>
	</div>
</div>
