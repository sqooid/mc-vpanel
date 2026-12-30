<script lang="ts">
	import { toast } from 'svelte-sonner';
	import PlayIcon from '@lucide/svelte/icons/play';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import SquareIcon from '@lucide/svelte/icons/square';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/components/status-badge.svelte';
	import type { RuntimeState } from '#lib/types.js';

	let { name }: { name: string } = $props();

	let status = $state<RuntimeState['status']>('stopped');
	let restartAt = $state<number | null>(null);
	let now = $state(Date.now());
	let busy = $state(false);

	$effect(() => {
		const source = new EventSource(
			`/api/servers/${encodeURIComponent(name)}/console/stream?logs=0`
		);
		const apply = (event: MessageEvent) => {
			const state = JSON.parse(event.data) as RuntimeState;
			status = state.status;
			restartAt = state.restartAt;
		};
		source.addEventListener('snapshot', apply);
		source.addEventListener('state', apply);
		return () => source.close();
	});

	$effect(() => {
		if (!restartAt) return;
		const timer = setInterval(() => (now = Date.now()), 500);
		return () => clearInterval(timer);
	});

	async function act(action: 'start' | 'stop' | 'restart' | 'kill') {
		busy = true;
		try {
			const res = await fetch(`/api/servers/${encodeURIComponent(name)}/actions`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Action failed');
			status = body.status;
			restartAt = body.restartAt;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Action failed');
		} finally {
			busy = false;
		}
	}

	const countdown = $derived(
		restartAt ? Math.max(0, Math.ceil((restartAt - now) / 1000)) : null
	);
	const canStart = $derived(status === 'stopped' || status === 'crashed');
	const canStop = $derived(status === 'running' || status === 'starting');
</script>

<div class="flex items-center gap-2">
	<StatusBadge {status} />
	{#if countdown !== null}
		<span class="text-muted-foreground text-xs">Restarting in {countdown}s</span>
	{/if}
	<Button size="sm" variant="outline" disabled={busy || !canStart} onclick={() => act('start')}>
		<PlayIcon />
		Start
	</Button>
	<Button size="sm" variant="outline" disabled={busy || !canStop} onclick={() => act('stop')}>
		<SquareIcon />
		Stop
	</Button>
	<Button
		size="sm"
		variant="outline"
		disabled={busy || status !== 'running'}
		onclick={() => act('restart')}
	>
		<RotateCwIcon />
		Restart
	</Button>
</div>
