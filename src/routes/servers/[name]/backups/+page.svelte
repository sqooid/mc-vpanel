<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import HardDriveDownloadIcon from '@lucide/svelte/icons/hard-drive-download';
	import SaveIcon from '@lucide/svelte/icons/save';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import type { BackupConfig, BackupInfo } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const apiBase = $derived(`/api/servers/${encodeURIComponent(data.instance.name)}`);

	const CRON_PRESETS = [
		{ value: '0 4 * * *', label: 'Daily at 04:00' },
		{ value: '0 */6 * * *', label: 'Every 6 hours' },
		{ value: '0 * * * *', label: 'Every hour' },
		{ value: '0 4 * * 0', label: 'Weekly (Sunday 04:00)' }
	];

	let enabled = $state(false);
	let cron = $state('0 4 * * *');
	let onStartup = $state(false);
	let onShutdown = $state(true);
	let retention = $state(7);
	let backups = $state<BackupInfo[]>([]);
	let loaded = $state(false);
	let saving = $state(false);
	let backingUp = $state(false);
	let deleteTarget = $state<BackupInfo | null>(null);

	const cronPreset = $derived(
		CRON_PRESETS.some((preset) => preset.value === cron.trim()) ? cron.trim() : 'custom'
	);
	const presetItems = [
		...CRON_PRESETS,
		{ value: 'custom', label: 'Custom' }
	];

	function applyConfig(config: BackupConfig) {
		enabled = config.enabled;
		cron = config.cron;
		onStartup = config.onStartup;
		onShutdown = config.onShutdown;
		retention = config.retention;
	}

	async function load() {
		try {
			const res = await fetch(`${apiBase}/backups`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to load backups');
			applyConfig(body.config);
			backups = body.backups;
			loaded = true;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to load backups');
		}
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			const res = await fetch(apiBase, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ backups: { enabled, cron: cron.trim(), onStartup, onShutdown, retention } })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to save backup settings');
			applyConfig(body.config.backups);
			toast.success('Backup settings saved');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to save backup settings');
		} finally {
			saving = false;
		}
	}

	async function backupNow() {
		backingUp = true;
		try {
			const res = await fetch(`${apiBase}/backups`, { method: 'POST' });
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Backup failed');
			toast.success(`Backup created: ${body.backup.file}`);
			await load();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Backup failed');
		} finally {
			backingUp = false;
		}
	}

	async function confirmDelete() {
		const target = deleteTarget;
		deleteTarget = null;
		if (!target) return;
		try {
			const res = await fetch(`${apiBase}/backups?file=${encodeURIComponent(target.file)}`, {
				method: 'DELETE'
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Delete failed');
			toast.success(`Deleted ${target.file}`);
			await load();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Delete failed');
		}
	}

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
		if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
		return `${(bytes / 1073741824).toFixed(2)} GB`;
	}

	function formatDate(iso: string): string {
		return new Date(iso).toLocaleString();
	}

	onMount(() => {
		void load();
	});
</script>

<div class="grid gap-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>Automatic backups</Card.Title>
			<Card.Description>
				Archives <code>world*</code>, <code>mods</code>, <code>config</code> and server files as
				<code>tar.gz</code> into the server's <code>backups/</code> folder. Libraries and logs are skipped.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<form onsubmit={save} class="grid gap-4">
				<div class="flex items-center justify-between gap-4">
					<div>
						<Label for="backups-enabled">Enable automatic backups</Label>
						<p class="text-muted-foreground mt-1 text-xs">
							Master switch for scheduled, startup and shutdown backups.
						</p>
					</div>
					<Switch id="backups-enabled" bind:checked={enabled} />
				</div>

				<div class="grid gap-4 sm:grid-cols-2">
					<div class="grid gap-1.5">
						<Label for="backups-preset">Schedule preset</Label>
						<Select.Root
							type="single"
							items={presetItems}
							value={cronPreset}
							onValueChange={(value) => {
								if (value && value !== 'custom') cron = String(value);
							}}
						>
							<Select.Trigger id="backups-preset" class="w-full">
								<Select.Value placeholder="Preset" />
							</Select.Trigger>
							<Select.Content>
								{#each CRON_PRESETS as preset (preset.value)}
									<Select.Item value={preset.value} label={preset.label}>{preset.label}</Select.Item>
								{/each}
								<Select.Item value="custom" label="Custom">Custom</Select.Item>
							</Select.Content>
						</Select.Root>
					</div>
					<div class="grid gap-1.5">
						<Label for="backups-cron">Cron expression</Label>
						<Input
							id="backups-cron"
							class="font-mono"
							placeholder="0 4 * * *"
							bind:value={cron}
							disabled={!enabled}
						/>
						<p class="text-muted-foreground text-xs">5 fields: minute hour day month weekday.</p>
					</div>
				</div>

				<div class="grid gap-3 sm:grid-cols-2">
					<div class="flex items-center justify-between gap-4">
						<Label for="backups-startup">Backup before startup</Label>
						<Switch id="backups-startup" bind:checked={onStartup} disabled={!enabled} />
					</div>
					<div class="flex items-center justify-between gap-4">
						<Label for="backups-shutdown">Backup after shutdown</Label>
						<Switch id="backups-shutdown" bind:checked={onShutdown} disabled={!enabled} />
					</div>
				</div>

				<div class="grid max-w-xs gap-1.5">
					<Label for="backups-retention">Backups to keep</Label>
					<Input id="backups-retention" type="number" min={1} max={1000} bind:value={retention} />
					<p class="text-muted-foreground text-xs">Older backups are pruned after each new backup.</p>
				</div>

				<div>
					<Button type="submit" disabled={saving}>
						<SaveIcon />
						{saving ? 'Saving…' : 'Save backup settings'}
					</Button>
				</div>
			</form>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<Card.Title>Backups</Card.Title>
					<Card.Description>Stored in <code>backups/</code> inside the server directory.</Card.Description>
				</div>
				<Button size="sm" disabled={backingUp} onclick={backupNow}>
					<HardDriveDownloadIcon />
					{backingUp ? 'Backing up…' : 'Backup now'}
				</Button>
			</div>
		</Card.Header>
		<Card.Content>
			{#if !loaded}
				<p class="text-muted-foreground text-sm">Loading backups…</p>
			{:else if backups.length === 0}
				<p class="text-muted-foreground text-sm">No backups yet.</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm">
						<thead class="text-muted-foreground border-b text-left text-xs">
							<tr>
								<th class="py-2 pr-4 font-medium">File</th>
								<th class="py-2 pr-4 font-medium">Size</th>
								<th class="py-2 pr-4 font-medium">Created</th>
								<th class="py-2 text-right font-medium">Actions</th>
							</tr>
						</thead>
						<tbody>
							{#each backups as backup (backup.file)}
								<tr class="border-b last:border-0">
									<td class="py-2 pr-4 font-mono text-xs">{backup.file}</td>
									<td class="py-2 pr-4 whitespace-nowrap">{formatSize(backup.size)}</td>
									<td class="py-2 pr-4 whitespace-nowrap">{formatDate(backup.createdAt)}</td>
									<td class="py-2 text-right">
										<div class="inline-flex items-center gap-1">
											<Button
												size="icon-sm"
												variant="ghost"
												title="Download"
												href={`${apiBase}/backups/download?file=${encodeURIComponent(backup.file)}`}
											>
												<DownloadIcon />
											</Button>
											<Button
												size="icon-sm"
												variant="ghost"
												title="Delete"
												onclick={() => (deleteTarget = backup)}
											>
												<Trash2Icon />
											</Button>
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Card.Content>
	</Card.Root>
</div>

<AlertDialog.Root open={deleteTarget !== null} onOpenChange={(open) => !open && (deleteTarget = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete backup?</AlertDialog.Title>
			<AlertDialog.Description class="font-mono text-xs">{deleteTarget?.file}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={confirmDelete}>Delete</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
