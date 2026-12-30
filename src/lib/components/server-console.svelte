<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { LogLine, RuntimeSnapshot, RuntimeState } from '#lib/types.js';

	let { name }: { name: string } = $props();

	let lines = $state<LogLine[]>([]);
	let status = $state<RuntimeState['status']>('stopped');
	let command = $state('');
	let history = $state<string[]>([]);
	let historyIndex = $state(-1);
	let follow = $state(true);
	let viewport: HTMLDivElement | undefined = $state();

	const MAX_LINES = 2000;
	const FLUSH_MS = 80;
	let pending: LogLine[] = [];
	let flushTimer: number | null = null;
	let lastSeq = 0;

	function scrollToBottom() {
		void tick().then(() => {
			if (viewport && follow) viewport.scrollTop = viewport.scrollHeight;
		});
	}

	function flushPending() {
		flushTimer = null;
		if (pending.length === 0) return;
		const batch = pending;
		pending = [];
		const next = lines.concat(batch);
		lines = next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
		if (follow) scrollToBottom();
	}

	function enqueueLine(line: LogLine) {
		if (line.seq <= lastSeq) return;
		lastSeq = line.seq;
		pending.push(line);
		if (!flushTimer) flushTimer = window.setTimeout(flushPending, FLUSH_MS);
	}

	$effect(() => {
		const source = new EventSource(`/api/servers/${encodeURIComponent(name)}/console/stream`);
		source.addEventListener('snapshot', (event) => {
			const snap = JSON.parse(event.data) as RuntimeSnapshot;
			lines = snap.logs;
			lastSeq = snap.logs.length > 0 ? snap.logs[snap.logs.length - 1].seq : 0;
			pending = [];
			status = snap.status;
			follow = true;
			scrollToBottom();
		});
		source.addEventListener('logs', (event) => {
			const batch = JSON.parse(event.data) as LogLine[];
			for (const line of batch) enqueueLine(line);
		});
		source.addEventListener('state', (event) => {
			status = (JSON.parse(event.data) as RuntimeState).status;
		});
		return () => {
			source.close();
			if (flushTimer) {
				window.clearTimeout(flushTimer);
				flushTimer = null;
			}
			pending = [];
		};
	});

	function onScroll() {
		if (!viewport) return;
		follow = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 32;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const text = command.trim();
		if (!text) return;
		command = '';
		history = [...history.filter((item) => item !== text), text];
		historyIndex = -1;
		try {
			const res = await fetch(`/api/servers/${encodeURIComponent(name)}/console`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ command: text })
			});
			if (!res.ok) {
				const body = await res.json();
				throw new Error(body.error ?? 'Command failed');
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Command failed');
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (history.length === 0) return;
			historyIndex =
				historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
			command = history[historyIndex];
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (historyIndex === -1) return;
			historyIndex += 1;
			if (historyIndex >= history.length) {
				historyIndex = -1;
				command = '';
			} else {
				command = history[historyIndex];
			}
		}
	}
</script>

<div
	class="dark flex h-[calc(100svh-16rem)] min-h-80 flex-col overflow-hidden rounded-lg border bg-zinc-950 font-mono text-[13px] leading-relaxed text-zinc-200 shadow-sm"
>
	<div
		bind:this={viewport}
		onscroll={onScroll}
		class="flex-1 overflow-y-auto px-3 py-2 break-words whitespace-pre-wrap"
	>
		{#if lines.length === 0}
			<p class="text-zinc-500">No console output yet. Start the server to see logs here.</p>
		{/if}
		{#each lines as line (line.seq)}
			<div
				class={line.source === 'stderr'
					? 'text-rose-400'
					: line.source === 'system'
						? 'text-sky-400'
						: 'text-zinc-200'}>{line.line}</div
			>
		{/each}
	</div>
	<form
		onsubmit={submit}
		class="flex items-center gap-2 border-t border-zinc-800 bg-zinc-900/60 px-3 py-2"
	>
		<span class="text-primary">$</span>
		<input
			bind:value={command}
			onkeydown={onKeydown}
			disabled={status !== 'running'}
			placeholder={status === 'running' ? 'Type a command and press Enter…' : 'Server is not running'}
			class="flex-1 bg-transparent text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:cursor-not-allowed"
			autocomplete="off"
			spellcheck="false"
		/>
		<Button
			type="submit"
			size="xs"
			variant="secondary"
			disabled={status !== 'running' || !command.trim()}>Send</Button
		>
	</form>
</div>
