<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import PlayIcon from '@lucide/svelte/icons/play';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import SaveIcon from '@lucide/svelte/icons/save';
	import SquareIcon from '@lucide/svelte/icons/square';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import type { SystemdStatus } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let status = $state<SystemdStatus | null>(null);
	let unitContent = $state('');
	let busy = $state(false);
	let saving = $state(false);
	let lastOutput = $state('');

	async function load() {
		try {
			const res = await fetch('/api/systemd');
			const body = (await res.json()) as SystemdStatus;
			if (!res.ok) throw new Error(body.error ?? 'Failed to read systemd status');
			status = body;
			unitContent = body.content ?? body.defaultContent;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to read systemd status');
		}
	}

	async function action(name: string) {
		busy = true;
		try {
			const res = await fetch('/api/systemd', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: name })
			});
			const body = await res.json();
			if (body.status) {
				status = body.status;
				unitContent = body.status.content ?? unitContent;
			}
			if (body.result?.output) lastOutput = body.result.output;
			if (!res.ok) throw new Error(body.error ?? body.result?.output ?? 'systemctl failed');
			toast.success(`systemd: ${name}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'systemctl failed');
		} finally {
			busy = false;
		}
	}

	async function saveUnit(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			const res = await fetch('/api/systemd', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ content: unitContent })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to save unit file');
			status = body;
			toast.success('Unit file saved and systemd reloaded');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to save unit file');
		} finally {
			saving = false;
		}
	}

	async function toggleServerAutostart(name: string, checked: boolean) {
		try {
			const res = await fetch(`/api/servers/${encodeURIComponent(name)}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ autoStart: checked })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to update');
			await invalidateAll();
			toast.success(`${name}: auto-start ${checked ? 'enabled' : 'disabled'}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to update');
		}
	}

	const activeVariant = $derived(
		status?.unit.activeState === 'active'
			? 'default'
			: status?.unit.activeState === 'failed'
				? 'destructive'
				: 'secondary'
	);
	const serviceEnabled = $derived(status?.unit.unitFileState === 'enabled');

	onMount(() => {
		void load();
	});
</script>

<div class="mb-6">
	<h1 class="text-2xl font-semibold tracking-tight">Lifecycle</h1>
	<p class="text-muted-foreground mt-1 text-sm">
		User-level systemd service for the panel and auto-start for Minecraft servers.
	</p>
</div>

<div class="grid gap-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>Panel systemd service</Card.Title>
			<Card.Description>
				<code>systemctl --user</code> unit <code>mc-panel.service</code>. With lingering enabled, the
				panel starts on boot and brings up servers with auto-start enabled.
			</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4">
			{#if !status}
				<p class="text-muted-foreground text-sm">Reading systemd status…</p>
			{:else if !status.available}
				<p class="text-destructive text-sm">
					user systemd is not available{status.error ? `: ${status.error}` : ''}
				</p>
			{:else}
				<div class="grid gap-2 text-sm sm:grid-cols-2">
					<div class="flex items-center gap-2">
						<span class="text-muted-foreground w-32 text-xs">State</span>
						<Badge variant={activeVariant}>{status.unit.activeState} ({status.unit.subState})</Badge>
					</div>
					<div class="flex items-center gap-2">
						<span class="text-muted-foreground w-32 text-xs">Boot</span>
						<Badge variant={status.unit.unitFileState === 'enabled' ? 'default' : 'secondary'}>
							{status.unit.unitFileState}
						</Badge>
					</div>
					<div class="flex items-center gap-2">
						<span class="text-muted-foreground w-32 text-xs">Linger</span>
						<span>{status.linger === null ? 'unknown' : status.linger ? 'enabled' : 'disabled'}</span>
					</div>
					<div class="flex items-center gap-2">
						<span class="text-muted-foreground w-32 text-xs">Main PID</span>
						<span class="font-mono text-xs">{status.unit.mainPid ?? '—'}</span>
					</div>
					{#if status.unit.fragmentPath}
						<div class="flex items-center gap-2 sm:col-span-2">
							<span class="text-muted-foreground w-32 text-xs">Unit path</span>
							<code class="text-xs">{status.unit.fragmentPath}</code>
						</div>
					{/if}
				</div>

				<div class="flex flex-wrap items-center gap-2">
					{#if !status.unit.exists}
						<Button disabled={busy} onclick={() => action('create')}>Create unit</Button>
					{:else}
						<Button size="sm" variant="outline" disabled={busy} onclick={() => action('start')}>
							<PlayIcon />
							Start
						</Button>
						<Button size="sm" variant="outline" disabled={busy} onclick={() => action('stop')}>
							<SquareIcon />
							Stop
						</Button>
						<Button size="sm" variant="outline" disabled={busy} onclick={() => action('restart')}>
							<RotateCwIcon />
							Restart
						</Button>
						<Button
							size="sm"
							variant={serviceEnabled ? 'secondary' : 'default'}
							disabled={busy}
							onclick={() => action(serviceEnabled ? 'disable' : 'enable')}
						>
							{serviceEnabled ? 'Disable at boot' : 'Enable at boot'}
						</Button>
						<Button size="sm" variant="destructive" disabled={busy} onclick={() => action('remove')}>
							<Trash2Icon />
							Remove unit
						</Button>
					{/if}
				</div>
				{#if lastOutput}
					<pre class="bg-muted/50 max-h-32 overflow-auto rounded p-2 font-mono text-xs whitespace-pre-wrap">{lastOutput}</pre>
				{/if}
			{/if}
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Unit file</Card.Title>
			<Card.Description>
				Edit the unit file directly. Changes are written to
				<code>~/.config/systemd/user/mc-panel.service</code> and reloaded.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<form onsubmit={saveUnit} class="grid gap-3">
				<textarea
					class="bg-background min-h-72 w-full rounded-md border p-3 font-mono text-xs leading-relaxed focus:outline-none focus-visible:ring-2"
					bind:value={unitContent}
					spellcheck="false"
				></textarea>
				<div class="flex flex-wrap items-center gap-2">
					<Button type="submit" disabled={saving}>
						<SaveIcon />
						{saving ? 'Saving…' : 'Save unit file'}
					</Button>
					<Button
						type="button"
						variant="outline"
						onclick={() => {
							if (status) unitContent = status.defaultContent;
						}}
					>
						Load default template
					</Button>
				</div>
			</form>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Minecraft servers at boot</Card.Title>
			<Card.Description>
				Servers with auto-start enabled are started by the panel when it boots.
			</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-3">
			{#if data.servers.length === 0}
				<p class="text-muted-foreground text-sm">No Minecraft servers registered yet.</p>
			{:else}
				{#each data.servers as server (server.name)}
					<div class="flex items-center justify-between gap-4">
						<div>
							<Label for={`autostart-${server.name}`}>{server.displayName}</Label>
							<p class="text-muted-foreground mt-1 font-mono text-xs">{server.name}</p>
						</div>
						<Switch
							id={`autostart-${server.name}`}
							checked={server.autoStart}
							onCheckedChange={(checked) => toggleServerAutostart(server.name, checked)}
						/>
					</div>
				{/each}
			{/if}
		</Card.Content>
	</Card.Root>
</div>
