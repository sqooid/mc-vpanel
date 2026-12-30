<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import AccentPicker from '#lib/components/accent-picker.svelte';
	import ModpackBrowser from '#lib/components/modpack-browser.svelte';
	import { DEFAULT_ACCENT } from '#lib/theme.js';
	import { LOADER_LABELS, LOADERS, type CfModpack, type Loader } from '#lib/types.js';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let name = $state('');
	let displayName = $state('');
	let source = $state<'manual' | 'modpack'>('manual');
	let loader = $state<Loader>('neoforge');
	let mcVersion = $state('');
	let loaderVersion = $state('');
	let port = $state(25565);
	let maxMemoryMb = $state(4096);
	let accent = $state(DEFAULT_ACCENT);
	let selectedMod = $state<CfModpack | null>(null);
	let selectedFileId = $state<number | null>(null);
	let submitting = $state(false);

	const sourceItems = [
		{ value: 'manual', label: 'Manual (loader + version)' },
		{ value: 'modpack', label: 'CurseForge modpack' }
	];
	const loaderItems = LOADERS.map((loader) => ({ value: loader, label: LOADER_LABELS[loader] }));

	function reset() {
		name = '';
		displayName = '';
		source = 'manual';
		loader = 'neoforge';
		mcVersion = '';
		loaderVersion = '';
		port = 25565;
		maxMemoryMb = 4096;
		accent = DEFAULT_ACCENT;
		selectedMod = null;
		selectedFileId = null;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const useModpack = source === 'modpack';
		if (useModpack && (!selectedMod || selectedFileId === null)) {
			toast.error('Choose a CurseForge modpack and a version');
			return;
		}
		submitting = true;
		try {
			const res = await fetch('/api/servers', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					name: name.trim().toLowerCase(),
					displayName: displayName.trim(),
					loader: useModpack ? 'neoforge' : loader,
					mcVersion: useModpack ? '' : mcVersion.trim(),
					loaderVersion: useModpack ? '' : loaderVersion.trim(),
					port,
					maxMemoryMb,
					accent,
					modpack: useModpack ? { modId: selectedMod!.id, fileId: selectedFileId } : undefined
				})
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to create server');
			open = false;
			reset();
			await invalidateAll();
			toast.success(`Created server "${body.config.displayName}"`);
			await goto(`/servers/${encodeURIComponent(body.name)}${useModpack ? '/modpacks' : ''}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to create server');
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[88svh] overflow-x-hidden overflow-y-auto sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>New server</Dialog.Title>
			<Dialog.Description>
				Creates a directory under the panel's servers folder and registers it here.
			</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submit} class="grid gap-4">
			<div class="grid gap-4 sm:grid-cols-2">
				<div class="grid gap-1.5">
					<Label for="create-name">Directory name</Label>
					<Input
						id="create-name"
						placeholder="atm10"
						required
						title="2-32 chars: a-z, 0-9, - or _"
						bind:value={name}
					/>
				</div>
				<div class="grid gap-1.5">
					<Label for="create-display">Display name</Label>
					<Input id="create-display" placeholder="ALL THE MODS 10" bind:value={displayName} />
				</div>
			</div>

			<div class="grid gap-1.5">
				<Label for="create-source">Server type</Label>
				<Select.Root
					type="single"
					items={sourceItems}
					value={source}
					onValueChange={(v) => (source = String(v) === 'modpack' ? 'modpack' : 'manual')}
				>
					<Select.Trigger id="create-source" class="w-full">
						<Select.Value placeholder="Server type" />
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="manual" label="Manual (loader + version)">Manual (loader + version)</Select.Item>
						<Select.Item value="modpack" label="CurseForge modpack">CurseForge modpack</Select.Item>
					</Select.Content>
				</Select.Root>
			</div>

			{#if source === 'modpack'}
				<div class="grid gap-1.5">
					<Label>CurseForge modpack</Label>
					<ModpackBrowser bind:selectedMod bind:selectedFileId />
					<p class="text-muted-foreground text-xs">
						The loader and Minecraft version are set from the modpack manifest. Mods that cannot be
						downloaded automatically will be listed on the Modpacks page with links and upload fields.
					</p>
				</div>
			{:else}
				<div class="grid gap-4 sm:grid-cols-2">
					<div class="grid gap-1.5">
						<Label for="create-loader">Loader</Label>
						<Select.Root
							type="single"
							items={loaderItems}
							value={loader}
							onValueChange={(v) => (loader = String(v) as Loader)}
						>
							<Select.Trigger id="create-loader" class="w-full">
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
						<Label for="create-mc">Minecraft version</Label>
						<Input id="create-mc" placeholder="1.21.1" required bind:value={mcVersion} />
					</div>
				</div>

				{#if loader !== 'vanilla'}
					<div class="grid gap-1.5">
						<Label for="create-lv">
							{loader === 'fabric' ? 'Fabric loader version' : `${loader} version`}
						</Label>
						<Input
							id="create-lv"
							placeholder={loader === 'fabric' ? '0.20.1' : loader === 'forge' ? '47.3.0' : '21.1.90'}
							required
							bind:value={loaderVersion}
						/>
					</div>
				{/if}
			{/if}

			<div class="grid gap-4 sm:grid-cols-2">
				<div class="grid gap-1.5">
					<Label for="create-port">Port</Label>
					<Input id="create-port" type="number" min={1} max={65535} bind:value={port} />
				</div>
				<div class="grid gap-1.5">
					<Label for="create-memory">Max memory (MB)</Label>
					<Input
						id="create-memory"
						type="number"
						min={256}
						max={65536}
						step={256}
						bind:value={maxMemoryMb}
					/>
				</div>
			</div>

			<div class="grid gap-1.5">
				<Label>Accent color</Label>
				<AccentPicker bind:value={accent} />
			</div>

			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={submitting}>
					{submitting ? 'Creating…' : 'Create server'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
