<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import CheckCircle2Icon from '@lucide/svelte/icons/check-circle-2';
	import PlugZapIcon from '@lucide/svelte/icons/plug-zap';
	import SaveIcon from '@lucide/svelte/icons/save';
	import XCircleIcon from '@lucide/svelte/icons/x-circle';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import type { PublicGlobalSettings } from '#lib/types.js';

	let loading = $state(true);
	let saving = $state(false);
	let testing = $state(false);
	let refreshSeconds = $state(3);
	let baseUrl = $state('');
	let model = $state('');
	let apiKey = $state('');
	let hasApiKey = $state(false);
	let testResult = $state<{ ok: boolean; message: string } | null>(null);

	async function load() {
		try {
			const res = await fetch('/api/settings');
			if (!res.ok) throw new Error('Failed to load settings');
			const settings = (await res.json()) as PublicGlobalSettings;
			refreshSeconds = settings.metricsRefreshSeconds;
			baseUrl = settings.openai.baseUrl;
			model = settings.openai.model;
			hasApiKey = settings.openai.hasApiKey;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to load settings');
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void load();
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		testResult = null;
		try {
			const openai: Record<string, string> = { baseUrl: baseUrl.trim(), model: model.trim() };
			if (apiKey.trim()) openai.apiKey = apiKey.trim();
			const res = await fetch('/api/settings', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ metricsRefreshSeconds: Number(refreshSeconds), openai })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to save settings');
			const settings = body as PublicGlobalSettings;
			refreshSeconds = settings.metricsRefreshSeconds;
			baseUrl = settings.openai.baseUrl;
			model = settings.openai.model;
			hasApiKey = settings.openai.hasApiKey;
			apiKey = '';
			toast.success('Settings saved');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to save settings');
		} finally {
			saving = false;
		}
	}

	async function removeApiKey() {
		saving = true;
		try {
			const res = await fetch('/api/settings', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ openai: { apiKey: '' } })
			});
			if (!res.ok) throw new Error('Failed to remove API key');
			const settings = (await res.json()) as PublicGlobalSettings;
			hasApiKey = settings.openai.hasApiKey;
			apiKey = '';
			toast.success('API key removed');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to remove API key');
		} finally {
			saving = false;
		}
	}

	async function testConnection() {
		testing = true;
		testResult = null;
		try {
			const res = await fetch('/api/settings/test', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					baseUrl: baseUrl.trim(),
					model: model.trim(),
					...(apiKey.trim() ? { apiKey: apiKey.trim() } : {})
				})
			});
			const body = (await res.json()) as { ok?: boolean; models?: string[]; error?: string };
			if (body.ok) {
				const models = body.models?.length ? ` — ${body.models.slice(0, 5).join(', ')}` : '';
				testResult = { ok: true, message: `Connection successful${models}` };
				toast.success('OpenAI-compatible endpoint reachable');
			} else {
				testResult = { ok: false, message: body.error ?? 'Connection failed' };
				toast.error('Endpoint test failed');
			}
		} catch (err) {
			testResult = {
				ok: false,
				message: err instanceof Error ? err.message : 'Connection failed'
			};
			toast.error('Endpoint test failed');
		} finally {
			testing = false;
		}
	}
</script>

<div class="mb-6">
	<h1 class="text-2xl font-semibold tracking-tight">Settings</h1>
	<p class="text-muted-foreground mt-1 text-sm">
		Panel-wide settings for all server instances.
	</p>
</div>

<form onsubmit={save} class="grid max-w-3xl gap-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>Metrics</Card.Title>
			<Card.Description>
				Controls how often per-server CPU, RAM, storage, startup and stop metrics refresh on the
				Console page.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<div class="grid max-w-xs gap-1.5">
				<Label for="metrics-refresh">Refresh interval (seconds)</Label>
				<Input
					id="metrics-refresh"
					type="number"
					min={1}
					max={60}
					step={1}
					bind:value={refreshSeconds}
					disabled={loading}
				/>
				<p class="text-muted-foreground text-xs">Default 3 seconds. Allowed range 1–60.</p>
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>OpenAI-compatible endpoint</Card.Title>
			<Card.Description>
				API endpoint for agent debugging and server management (OpenAI, Ollama, LM Studio, vLLM,
				llama.cpp, …). The API key is stored in <code>panel-settings.json</code> and never sent
				back to the browser.
			</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4">
			<div class="grid gap-1.5">
				<Label for="openai-base-url">Base URL</Label>
				<Input
					id="openai-base-url"
					placeholder="https://api.openai.com/v1"
					bind:value={baseUrl}
					disabled={loading}
					autocomplete="off"
					spellcheck="false"
				/>
				<p class="text-muted-foreground text-xs">
					Include the API version path, e.g. <code>http://localhost:11434/v1</code>.
				</p>
			</div>
			<div class="grid gap-1.5 sm:grid-cols-2">
				<div class="grid gap-1.5">
					<Label for="openai-model">Model</Label>
					<Input
						id="openai-model"
						placeholder="gpt-4o-mini"
						bind:value={model}
						disabled={loading}
						autocomplete="off"
						spellcheck="false"
					/>
				</div>
				<div class="grid gap-1.5">
					<div class="flex items-center justify-between gap-2">
						<Label for="openai-api-key">API key</Label>
						{#if hasApiKey}
							<button
								type="button"
								class="text-muted-foreground hover:text-foreground text-xs underline underline-offset-2"
								onclick={removeApiKey}
								disabled={saving}
							>
								Remove saved key
							</button>
						{/if}
					</div>
					<Input
						id="openai-api-key"
						type="password"
						placeholder={hasApiKey ? 'Saved — leave blank to keep' : 'sk-… (optional for local hosts)'}
						bind:value={apiKey}
						disabled={loading}
						autocomplete="new-password"
					/>
				</div>
			</div>
			{#if testResult}
				<div
					class={testResult.ok
						? 'flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300'
						: 'border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-sm'}
				>
					{#if testResult.ok}
						<CheckCircle2Icon class="mt-0.5 size-4 shrink-0" />
					{:else}
						<XCircleIcon class="mt-0.5 size-4 shrink-0" />
					{/if}
					<span class="break-words">{testResult.message}</span>
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<div class="flex flex-wrap items-center gap-2">
		<Button type="submit" disabled={saving || loading}>
			<SaveIcon />
			{saving ? 'Saving…' : 'Save settings'}
		</Button>
		<Button
			type="button"
			variant="outline"
			onclick={testConnection}
			disabled={testing || loading || !baseUrl.trim()}
		>
			<PlugZapIcon />
			{testing ? 'Testing…' : 'Test connection'}
		</Button>
	</div>
</form>
