<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import BotIcon from '@lucide/svelte/icons/bot';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import SendIcon from '@lucide/svelte/icons/send';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import SquareIcon from '@lucide/svelte/icons/square';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import WrenchIcon from '@lucide/svelte/icons/wrench';
	import XIcon from '@lucide/svelte/icons/x';
	import { agentContextProviders } from '#lib/agent-context.svelte.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type {
		AgentApproval,
		AgentContextItem,
		AgentMessage,
		AgentSnapshot,
		RuntimeState
	} from '#lib/types.js';
	import { cn } from '#lib/utils.js';

	let { name }: { name: string } = $props();

	let transcript = $state<AgentMessage[]>([]);
	let status = $state<'idle' | 'running'>('idle');
	let configured = $state(true);
	let model = $state<string | null>(null);
	let agentError = $state<string | null>(null);
	let pendingApproval = $state<AgentApproval | null>(null);

	let open = $state(false);
	let input = $state('');
	let sending = $state(false);
	let approving = $state(false);
	let clearing = $state(false);
	let scrollEl: HTMLDivElement | undefined = $state();

	let selectedText = $state('');
	let excluded = $state<Record<string, boolean>>({});

	let runtimeState = $state<RuntimeState | null>(null);
	let now = $state(Date.now());
	let failureContext = $state<AgentContextItem | null>(null);
	let failureLoadedAt: string | null = null;
	let dismissedFailureAt = $state<string | null>(null);
	let failureLoading = $state(false);

	const apiBase = $derived(`/api/servers/${encodeURIComponent(name)}`);

	const providers = $derived(agentContextProviders());

	const contextItems = $derived.by(() => {
		const items: AgentContextItem[] = [];
		const pathname = page.url.pathname;
		items.push({
			kind: 'page',
			label: `Page: ${pathname.split('/')[3] || 'server'}`,
			text: JSON.stringify({
				server: name,
				path: pathname,
				search: page.url.search,
				section: pathname.split('/')[3] ?? ''
			})
		});
		if (selectedText.trim()) {
			items.push({
				kind: 'selection',
				label: `Selection (${selectedText.length} chars)`,
				text: selectedText
			});
		}
		if (failureContext) items.push(failureContext);
		for (const provider of providers) {
			const item = provider.get();
			if (item && item.text.trim()) items.push(item);
		}
		return items;
	});

	const activeContext = $derived(contextItems.filter((item) => !excluded[item.kind]));

	const startupFailure = $derived(runtimeState?.startupFailure ?? null);
	const showFailureBanner = $derived(
		runtimeState?.status === 'crashed' &&
			startupFailure !== null &&
			dismissedFailureAt !== startupFailure.at
	);
	const restartCountdown = $derived(
		runtimeState?.restartAt ? Math.max(0, Math.ceil((runtimeState.restartAt - now) / 1000)) : null
	);

	$effect(() => {
		if (!runtimeState?.restartAt) return;
		const timer = setInterval(() => (now = Date.now()), 500);
		return () => clearInterval(timer);
	});

	$effect(() => {
		const onSelectionChange = () => {
			const text = window.getSelection()?.toString().trim() ?? '';
			if (text) selectedText = text.length > 6000 ? text.slice(0, 6000) : text;
		};
		document.addEventListener('selectionchange', onSelectionChange);
		return () => document.removeEventListener('selectionchange', onSelectionChange);
	});

	// Agent conversation stream.
	$effect(() => {
		const source = new EventSource(`${apiBase}/agent/stream`);
		const parse = <T,>(event: Event): T => JSON.parse((event as MessageEvent).data) as T;
		const upsert = (entry: AgentMessage) => {
			const index = transcript.findIndex((item) => item.id === entry.id);
			if (index >= 0) {
				const next = [...transcript];
				next[index] = entry;
				transcript = next;
			} else {
				transcript = [...transcript, entry];
			}
		};
		source.addEventListener('snapshot', (event) => {
			const snap = parse<AgentSnapshot>(event);
			transcript = snap.transcript;
			status = snap.status;
			configured = snap.configured;
			model = snap.model;
			agentError = snap.error;
			pendingApproval = snap.pendingApproval;
		});
		source.addEventListener('message', (event) => {
			upsert(parse<AgentMessage>(event));
			scheduleScroll();
		});
		source.addEventListener('assistant_delta', (event) => {
			const data = parse<{ id: string; delta: string }>(event);
			const index = transcript.findIndex((item) => item.id === data.id);
			if (index < 0) return;
			const entry = transcript[index];
			if (entry.role !== 'assistant') return;
			const next = [...transcript];
			next[index] = { ...entry, text: entry.text + data.delta, streaming: true };
			transcript = next;
			scheduleScroll();
		});
		source.addEventListener('assistant_end', (event) => {
			const data = parse<{ id: string; text: string }>(event);
			const index = transcript.findIndex((item) => item.id === data.id);
			if (index < 0) return;
			const entry = transcript[index];
			if (entry.role !== 'assistant') return;
			const next = [...transcript];
			next[index] = { ...entry, text: data.text, streaming: false };
			transcript = next;
			scheduleScroll();
		});
		source.addEventListener('tool_end', (event) => {
			const data = parse<{ id: string; status: 'done' | 'error' | 'denied'; result?: string }>(
				event
			);
			const index = transcript.findIndex((item) => item.id === data.id);
			if (index < 0) return;
			const entry = transcript[index];
			if (entry.role !== 'tool') return;
			const next = [...transcript];
			next[index] = { ...entry, status: data.status, result: data.result };
			transcript = next;
		});
		source.addEventListener('approval', (event) => {
			pendingApproval = parse<AgentApproval>(event);
		});
		source.addEventListener('approval_resolved', (event) => {
			const data = parse<{ id: string }>(event);
			if (pendingApproval?.id === data.id) pendingApproval = null;
		});
		source.addEventListener('state', (event) => {
			const data = parse<{
				status: 'idle' | 'running';
				configured: boolean;
				model: string | null;
				error: string | null;
			}>(event);
			status = data.status;
			configured = data.configured;
			model = data.model;
			agentError = data.error;
		});
		return () => source.close();
	});

	// Server runtime state (for startup failure detection).
	$effect(() => {
		const source = new EventSource(`${apiBase}/console/stream?logs=0`);
		const apply = (event: Event) => {
			const state = JSON.parse((event as MessageEvent).data) as RuntimeState;
			runtimeState = state;
			if (state.startupFailure) {
				void loadFailureContext(state.startupFailure.at);
			} else {
				failureContext = null;
				failureLoadedAt = null;
			}
		};
		source.addEventListener('snapshot', apply);
		source.addEventListener('state', apply);
		return () => source.close();
	});

	async function loadFailureContext(failureAt: string): Promise<void> {
		if (failureLoadedAt === failureAt) return;
		failureLoadedAt = failureAt;
		failureLoading = true;
		try {
			const res = await fetch(`${apiBase}/agent/startup-context`);
			if (!res.ok) throw new Error('Failed to load startup diagnostics');
			const body = (await res.json()) as { items?: AgentContextItem[] };
			failureContext = body.items?.[0] ?? null;
		} catch {
			failureLoadedAt = null;
			failureContext = null;
		} finally {
			failureLoading = false;
		}
	}

	async function debugStartupFailure(): Promise<void> {
		const failure = runtimeState?.startupFailure;
		if (failure) await loadFailureContext(failure.at);
		excluded = { ...excluded, 'startup-failure': false };
		open = true;
		if (!input.trim()) {
			input =
				'My server failed to start. Diagnose the cause from the startup logs and crash report in the attached context, explain what went wrong, and fix it.';
		}
		scheduleScroll();
	}

	async function send(): Promise<void> {
		const text = input.trim();
		if (!text || status === 'running' || sending) return;
		sending = true;
		try {
			const res = await fetch(`${apiBase}/agent`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					message: text,
					context: activeContext
				})
			});
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) throw new Error(body.error ?? 'Failed to send message');
			input = '';
			scheduleScroll();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to send message');
		} finally {
			sending = false;
		}
	}

	async function abort(): Promise<void> {
		try {
			await fetch(`${apiBase}/agent/abort`, { method: 'POST' });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to stop agent');
		}
	}

	async function respondApproval(approve: boolean): Promise<void> {
		const approval = pendingApproval;
		if (!approval) return;
		approving = true;
		try {
			const res = await fetch(`${apiBase}/agent/approve`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id: approval.id, approve })
			});
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) throw new Error(body.error ?? 'Failed to respond to approval');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to respond to approval');
		} finally {
			approving = false;
		}
	}

	async function clearConversation(): Promise<void> {
		clearing = true;
		try {
			const res = await fetch(`${apiBase}/agent`, { method: 'DELETE' });
			if (!res.ok) throw new Error('Failed to clear conversation');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to clear conversation');
		} finally {
			clearing = false;
		}
	}

	let scrollFrame: number | null = null;
	function scheduleScroll(): void {
		if (scrollFrame !== null) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = null;
			if (!open || !scrollEl) return;
			scrollEl.scrollTop = scrollEl.scrollHeight;
		});
	}

	function toggleContext(kind: string): void {
		excluded = { ...excluded, [kind]: !excluded[kind] };
	}

	function toolArgsSummary(args: unknown): string {
		let text: string;
		try {
			text = typeof args === 'string' ? args : JSON.stringify(args ?? {});
		} catch {
			text = String(args);
		}
		return text.length > 160 ? `${text.slice(0, 160)}…` : text;
	}

	function onComposerKeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			void send();
		}
	}
</script>

{#if showFailureBanner && startupFailure}
	<div
		class="border-destructive/50 bg-destructive/10 mb-4 flex flex-wrap items-start gap-3 rounded-lg border px-4 py-3"
		role="alert"
	>
		<TriangleAlertIcon class="text-destructive mt-0.5 size-5 shrink-0" />
		<div class="min-w-0 flex-1">
			<div class="text-sm font-semibold">Server failed to start</div>
			<div class="text-muted-foreground mt-0.5 text-sm break-words">{startupFailure.reason}</div>
			{#if restartCountdown !== null && restartCountdown > 0}
				<div class="text-muted-foreground mt-1 text-xs">
					Auto-restart in {restartCountdown}s
				</div>
			{/if}
		</div>
		<div class="flex items-center gap-2">
			<Button size="sm" onclick={debugStartupFailure} disabled={failureLoading}>
				<SparklesIcon />
				Debug with AI
			</Button>
			<Button
				size="icon-sm"
				variant="ghost"
				aria-label="Dismiss startup failure"
				title="Dismiss"
				onclick={() => {
					if (startupFailure) dismissedFailureAt = startupFailure.at;
				}}
			>
				<XIcon class="size-4" />
			</Button>
		</div>
	</div>
{/if}

{#if !open}
	<button
		type="button"
		class="bg-primary text-primary-foreground fixed right-4 bottom-4 z-50 flex size-12 items-center justify-center rounded-full shadow-lg transition-transform hover:scale-105"
		aria-label="Open server agent"
		title="Server agent"
		onclick={() => {
			open = true;
			scheduleScroll();
		}}
	>
		<BotIcon class="size-5" />
		{#if pendingApproval || showFailureBanner}
			<span
				class="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-amber-500 ring-2 ring-background"
			></span>
		{/if}
	</button>
{:else}
	<div
		class="bg-background fixed right-4 bottom-4 z-50 flex h-[min(72vh,640px)] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border shadow-2xl"
	>
		<div class="flex items-center gap-2 border-b px-3 py-2">
			<BotIcon class="text-primary size-4" />
			<span class="text-sm font-medium">Server agent</span>
			{#if model}
				<Badge variant="outline" class="max-w-40 truncate text-[10px]">{model}</Badge>
			{/if}
			<div class="ml-auto flex items-center gap-1">
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="Clear conversation"
					title="Clear conversation"
					disabled={clearing || status === 'running'}
					onclick={clearConversation}
				>
					<Trash2Icon class="size-4" />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="Close agent"
					title="Close"
					onclick={() => (open = false)}
				>
					<XIcon class="size-4" />
				</Button>
			</div>
		</div>

		<div class="border-b px-3 py-2">
			<div class="text-muted-foreground mb-1.5 flex items-center gap-1 text-[11px] font-medium tracking-wide uppercase">
				<PaperclipIcon class="size-3" />
				Context sent with next message
			</div>
			{#if contextItems.length === 0}
				<span class="text-muted-foreground text-xs">No page context available.</span>
			{:else}
				<div class="flex flex-wrap gap-1">
					{#each contextItems as item (item.kind)}
						<button
							type="button"
							class={cn(
								'rounded-full border px-2 py-0.5 text-[11px] transition-colors',
								excluded[item.kind]
									? 'text-muted-foreground border-border line-through opacity-60'
									: 'border-primary/40 bg-primary/10 text-foreground'
							)}
							title={excluded[item.kind] ? 'Click to include' : 'Click to exclude'}
							onclick={() => toggleContext(item.kind)}
						>
							{item.label}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<div bind:this={scrollEl} class="flex-1 space-y-3 overflow-y-auto px-3 py-3 text-sm">
			{#if transcript.length === 0}
				<div class="text-muted-foreground grid gap-2 text-xs">
					<p>
						Ask the agent to inspect logs, metrics, files or run server actions. Destructive actions
						require your approval.
					</p>
					{#if !configured}
						<div class="border-primary/30 bg-primary/5 grid gap-2 rounded-md border p-3 text-sm">
							<p class="text-foreground">No OpenAI-compatible endpoint is configured.</p>
							<p>Configure a base URL and model in global settings to enable the agent.</p>
							<div>
								<Button size="sm" variant="outline" href="/settings">Open Settings</Button>
							</div>
						</div>
					{/if}
				</div>
			{/if}
			{#each transcript as message (message.id)}
				{#if message.role === 'user'}
					<div class="flex justify-end">
						<div class="bg-primary/10 max-w-[90%] rounded-lg px-3 py-2">
							<div class="break-words whitespace-pre-wrap">{message.text}</div>
							{#if message.contextLabels?.length}
								<div class="text-muted-foreground mt-1 text-[10px]">
									Context: {message.contextLabels.join(' · ')}
								</div>
							{/if}
						</div>
					</div>
				{:else if message.role === 'assistant'}
					<div
						class={cn(
							'break-words whitespace-pre-wrap',
							message.error && 'text-destructive',
							message.streaming && 'after:animate-pulse after:content-["▍"]'
						)}
					>
						{message.text}
					</div>
				{:else}
					<div class="bg-muted/40 rounded-md border px-2 py-1.5 text-xs">
						<div class="flex items-center gap-1.5">
							<WrenchIcon class="text-muted-foreground size-3.5 shrink-0" />
							<span class="font-medium">{message.label}</span>
							<span class="text-muted-foreground truncate font-mono text-[10px]">
								{toolArgsSummary(message.args)}
							</span>
							<Badge
								variant={
									message.status === 'error' || message.status === 'denied'
										? 'destructive'
										: message.status === 'done'
											? 'secondary'
											: 'outline'
								}
								class="ml-auto shrink-0 text-[10px]"
							>
								{message.status === 'running' ? 'running…' : message.status}
							</Badge>
						</div>
						{#if message.result}
							<details class="mt-1">
								<summary class="text-muted-foreground cursor-pointer text-[11px]">Result</summary>
								<pre class="mt-1 max-h-40 overflow-auto font-mono text-[11px] break-words whitespace-pre-wrap">{message.result}</pre>
							</details>
						{/if}
					</div>
				{/if}
			{/each}
		</div>

		{#if pendingApproval}
			<div class="border-t border-amber-500/40 bg-amber-500/10 px-3 py-2">
				<div class="text-sm font-medium">Approval required: {pendingApproval.label}</div>
				<pre class="text-muted-foreground mt-1 font-mono text-[11px] break-words whitespace-pre-wrap">{toolArgsSummary(pendingApproval.args)}</pre>
				<div class="mt-2 flex items-center gap-2">
					<Button size="sm" disabled={approving} onclick={() => respondApproval(true)}>
						Approve
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={approving}
						onclick={() => respondApproval(false)}
					>
						Deny
					</Button>
				</div>
			</div>
		{/if}

		{#if agentError && status !== 'running' && !pendingApproval}
			<div class="text-destructive border-t px-3 py-1.5 text-[11px] break-words">{agentError}</div>
		{/if}

		<form
			onsubmit={(event) => {
				event.preventDefault();
				void send();
			}}
			class="flex items-end gap-2 border-t p-2"
		>
			<textarea
				bind:value={input}
				onkeydown={onComposerKeydown}
				rows="2"
				placeholder={configured
					? 'Ask the agent… (Enter to send, Shift+Enter for newline)'
					: 'Configure an endpoint in Settings to use the agent'}
				disabled={status === 'running' || !configured}
				class="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 min-h-16 flex-1 resize-none rounded-md border bg-transparent px-2.5 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50"
				spellcheck="false"
			></textarea>
			<div class="flex flex-col gap-1">
				{#if status === 'running'}
					<Button
						type="button"
						size="icon-sm"
						variant="outline"
						aria-label="Stop agent"
						title="Stop"
						onclick={abort}
					>
						<SquareIcon class="size-4" />
					</Button>
				{:else}
					<Button
						type="submit"
						size="icon-sm"
						aria-label="Send message"
						title="Send"
						disabled={sending || !input.trim() || !configured}
					>
						<SendIcon class="size-4" />
					</Button>
				{/if}
			</div>
		</form>
	</div>
{/if}
