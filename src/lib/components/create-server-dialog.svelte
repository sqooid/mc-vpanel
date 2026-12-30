<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import AccentPicker from '#lib/components/accent-picker.svelte';
	import { DEFAULT_ACCENT } from '#lib/theme.js';
	import { LOADERS, type Loader } from '#lib/types.js';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let name = $state('');
	let displayName = $state('');
	let loader = $state<Loader>('neoforge');
	let mcVersion = $state('');
	let loaderVersion = $state('');
	let port = $state(25565);
	let maxMemoryMb = $state(4096);
	let accent = $state(DEFAULT_ACCENT);
	let submitting = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		submitting = true;
		try {
			const res = await fetch('/api/servers', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					name: name.trim().toLowerCase(),
					displayName: displayName.trim(),
					loader,
					mcVersion: mcVersion.trim(),
					loaderVersion: loaderVersion.trim(),
					port,
					maxMemoryMb,
					accent
				})
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to create server');
			open = false;
			await invalidateAll();
			toast.success(`Created server "${body.config.displayName}"`);
			await goto(`/servers/${encodeURIComponent(body.name)}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to create server');
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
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

			<div class="grid gap-4 sm:grid-cols-2">
				<div class="grid gap-1.5">
					<Label for="create-loader">Loader</Label>
					<Select.Root
						type="single"
						value={loader}
						onValueChange={(v) => (loader = v as Loader)}
					>
						<Select.Trigger id="create-loader" class="w-full">
							<Select.Value placeholder="Loader" />
						</Select.Trigger>
						<Select.Content>
							{#each LOADERS as item (item)}
								<Select.Item value={item} label={item}>{item}</Select.Item>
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
						placeholder={loader === 'fabric' ? '0.16.10' : loader === 'forge' ? '47.3.0' : '21.1.90'}
						required
						bind:value={loaderVersion}
					/>
				</div>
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
