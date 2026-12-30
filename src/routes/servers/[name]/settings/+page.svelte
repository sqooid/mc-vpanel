<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import SaveIcon from '@lucide/svelte/icons/save';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import AccentPicker from '#lib/components/accent-picker.svelte';
	import { LOADER_LABELS, LOADERS, type Loader, type ServerConfig } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let displayName = $state('');
	let loader = $state<Loader>('vanilla');
	let mcVersion = $state('');
	let loaderVersion = $state('');
	let port = $state(25565);
	let minMemoryMb = $state(1024);
	let maxMemoryMb = $state(4096);
	let javaPath = $state('');
	let autoStart = $state(false);
	let accent = $state('#10b981');
	let restart = $state({ onCrash: true, delaySeconds: 10, maxCrashes: 3, crashWindowMinutes: 10 });
	let saving = $state(false);
	let deleteOpen = $state(false);

	const loaderItems = LOADERS.map((item) => ({ value: item, label: LOADER_LABELS[item] }));

	// Sync form fields whenever the loaded instance changes (save, navigation, ...).
	$effect(() => {
		const config = data.instance.config;
		displayName = config.displayName;
		loader = config.loader;
		mcVersion = config.mcVersion;
		loaderVersion = config.loaderVersion;
		port = config.port;
		minMemoryMb = config.minMemoryMb;
		maxMemoryMb = config.maxMemoryMb;
		javaPath = config.javaPath;
		autoStart = config.autoStart;
		accent = config.accent;
		restart = { ...config.restart };
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			const res = await fetch(`/api/servers/${encodeURIComponent(data.instance.name)}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					displayName,
					loader,
					mcVersion,
					loaderVersion,
					port,
					minMemoryMb,
					maxMemoryMb,
					javaPath,
					autoStart,
					accent,
					restart
				} satisfies Partial<ServerConfig>)
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to save');
			await invalidateAll();
			toast.success('Settings saved');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to save');
		} finally {
			saving = false;
		}
	}

	async function remove() {
		try {
			const res = await fetch(
				`/api/servers/${encodeURIComponent(data.instance.name)}?confirm=${encodeURIComponent(data.instance.name)}`,
				{ method: 'DELETE' }
			);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to delete');
			toast.success(`Deleted server "${data.instance.config.displayName}"`);
			await invalidateAll();
			await goto('/');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to delete');
		}
	}
</script>

<div class="mb-6">
	<h1 class="text-2xl font-semibold tracking-tight">{data.instance.config.displayName}</h1>
	<p class="text-muted-foreground mt-1 font-mono text-xs">{data.instance.name}</p>
</div>

<form onsubmit={save} class="grid gap-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>General</Card.Title>
			<Card.Description>Identity and appearance of this server instance.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="grid gap-1.5">
				<Label for="display-name">Display name</Label>
				<Input id="display-name" bind:value={displayName} />
			</div>
			<div class="grid gap-1.5">
				<Label for="accent">Accent color</Label>
				<AccentPicker bind:value={accent} />
			</div>
			<div class="flex items-center justify-between gap-4 sm:col-span-2">
				<div>
					<Label for="autostart">Start automatically with the panel</Label>
					<p class="text-muted-foreground mt-1 text-xs">
						Starts this server when the panel boots.
					</p>
				</div>
				<Switch id="autostart" bind:checked={autoStart} />
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Installation</Card.Title>
			<Card.Description>Loader and Minecraft version to download.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-3">
			<div class="grid gap-1.5">
				<Label for="loader">Loader</Label>
				<Select.Root
					type="single"
					items={loaderItems}
					value={loader}
					onValueChange={(v) => (loader = v as Loader)}
				>
					<Select.Trigger id="loader" class="w-full">
						<Select.Value placeholder="Loader" />
					</Select.Trigger>
					<Select.Content>
						{#each LOADERS as item (item)}
							<Select.Item value={item} label={LOADER_LABELS[item]}>
								{LOADER_LABELS[item]}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			<div class="grid gap-1.5">
				<Label for="mc-version">Minecraft version</Label>
				<Input id="mc-version" placeholder="1.21.1" bind:value={mcVersion} />
			</div>
			<div class="grid gap-1.5">
				<Label for="loader-version">Loader version</Label>
				<Input
					id="loader-version"
					disabled={loader === 'vanilla'}
					placeholder={loader === 'vanilla' ? 'n/a' : 'e.g. 21.1.90'}
					bind:value={loaderVersion}
				/>
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Runtime</Card.Title>
			<Card.Description>Port, memory and Java settings.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="grid gap-1.5">
				<Label for="port">Port</Label>
				<Input id="port" type="number" min={1} max={65535} bind:value={port} />
			</div>
			<div class="grid gap-1.5">
				<Label for="java-path">Java binary (optional)</Label>
				<Input id="java-path" placeholder="java" bind:value={javaPath} />
			</div>
			<div class="grid gap-1.5">
				<Label for="min-memory">Min memory (MB)</Label>
				<Input id="min-memory" type="number" min={128} step={128} bind:value={minMemoryMb} />
			</div>
			<div class="grid gap-1.5">
				<Label for="max-memory">Max memory (MB)</Label>
				<Input id="max-memory" type="number" min={128} step={128} bind:value={maxMemoryMb} />
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Automatic restarts</Card.Title>
			<Card.Description>Restart the server when it crashes.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="flex items-center justify-between gap-4 sm:col-span-2">
				<Label for="restart-on-crash">Restart on crash</Label>
				<Switch id="restart-on-crash" bind:checked={restart.onCrash} />
			</div>
			<div class="grid gap-1.5">
				<Label for="restart-delay">Delay (seconds)</Label>
				<Input
					id="restart-delay"
					type="number"
					min={0}
					bind:value={restart.delaySeconds}
					disabled={!restart.onCrash}
				/>
			</div>
			<div class="grid gap-1.5">
				<Label for="restart-window">Crash window (minutes)</Label>
				<Input
					id="restart-window"
					type="number"
					min={1}
					bind:value={restart.crashWindowMinutes}
					disabled={!restart.onCrash}
				/>
			</div>
			<div class="grid gap-1.5">
				<Label for="restart-max">Max crashes per window</Label>
				<Input
					id="restart-max"
					type="number"
					min={0}
					bind:value={restart.maxCrashes}
					disabled={!restart.onCrash}
				/>
			</div>
		</Card.Content>
	</Card.Root>

	<div class="flex items-center gap-2">
		<Button type="submit" disabled={saving}>
			<SaveIcon />
			{saving ? 'Saving…' : 'Save changes'}
		</Button>
	</div>
</form>

<Card.Root class="border-destructive/40 mt-6">
	<Card.Header>
		<Card.Title class="text-destructive">Danger zone</Card.Title>
		<Card.Description>
			Deletes the server directory and everything in it, including worlds and backups.
		</Card.Description>
	</Card.Header>
	<Card.Content>
		<div>
			<Button variant="destructive" onclick={() => (deleteOpen = true)}>
				<Trash2Icon />
				Delete server
			</Button>
		</div>
	</Card.Content>
</Card.Root>

<AlertDialog.Root bind:open={deleteOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete "{data.instance.config.displayName}"?</AlertDialog.Title>
			<AlertDialog.Description>
				This permanently removes the directory <code>{data.instance.name}</code> and all of its files.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>Delete</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
