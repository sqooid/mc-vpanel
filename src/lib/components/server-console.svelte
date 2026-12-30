<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import { registerAgentContext } from '#lib/agent-context.svelte.js';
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

	function jumpToBottom() {
		follow = true;
		if (!viewport) return;
		viewport.scrollTop = viewport.scrollHeight;
	}

	onMount(() =>
		registerAgentContext({
			id: 'console',
			label: 'Console tail',
			get: () => {
				if (lines.length === 0) return null;
				const tail = lines.slice(-80);
				return {
					kind: 'console',
					label: `Console tail (${tail.length} lines, ${status})`,
					text: `Console status: ${status}\n${tail.map((line) => line.line).join('\n')}`
				};
			}
		})
	);

	let viewLines = $derived(
		lines.map((line) => {
			const prefix = line.line.startsWith('> ') ? null : /^(\[[^\]]+\]\s*)/.exec(line.line);
			return {
				seq: line.seq,
				tone: lineClass(line) || 'text-zinc-200',
				mark: prefix ? prefix[1] : null,
				body: prefix ? line.line.slice(prefix[1].length) : line.line
			};
		})
	);

	function lineClass(line: LogLine): string {
		if (line.line.startsWith('> ')) return 'text-primary font-semibold';
		if (line.source === 'system') {
			return /\b(error|failed?|crash(ed)?|exception|not found)\b/i.test(line.line)
				? 'text-rose-400'
				: 'text-sky-400';
		}
		if (line.source === 'stderr') return 'text-rose-400';
		if (/\b(ERROR|FATAL|SEVERE)\b|Exception\b|^\s+at [\w.$]/.test(line.line)) return 'text-rose-400';
		if (/\bWARN(ING)?\b/.test(line.line)) return 'text-amber-300';
		if (/\b(DEBUG|TRACE)\b/.test(line.line)) return 'text-zinc-500';
		if (/\bDone \(/.test(line.line)) return 'text-emerald-400';
		if (/<\w[^>]*>/.test(line.line)) return 'text-cyan-200';
		return '';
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
	class="dark relative flex h-[calc(100svh-22rem)] min-h-80 flex-col overflow-hidden rounded-lg border bg-zinc-950 font-mono text-[13px] leading-relaxed text-zinc-200 shadow-sm"
>
	<div
		bind:this={viewport}
		onscroll={onScroll}
		class="flex-1 overflow-y-auto px-3 py-2 break-words whitespace-pre-wrap"
	>
		{#if lines.length === 0}
			<p class="text-zinc-500">No console output yet. Start the server to see logs here.</p>
		{/if}
		{#each viewLines as line (line.seq)}
			<div class={line.tone}>
				{#if line.mark}
					<span class="text-zinc-500">{line.mark}</span>{line.body}{:else}{line.body}{/if}
			</div>
		{/each}
	</div>
	{#if !follow && lines.length > 0}
		<Button
			type="button"
			size="icon-sm"
			variant="secondary"
			aria-label="Scroll to bottom"
			title="Scroll to bottom"
			class="absolute right-4 bottom-14 z-10 rounded-full border border-zinc-700 bg-zinc-800 text-zinc-100 shadow-lg hover:bg-zinc-700"
			onclick={jumpToBottom}
		>
			<ArrowDownIcon class="size-4" />
		</Button>
	{/if}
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
