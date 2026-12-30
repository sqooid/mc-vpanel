<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import PackageIcon from '@lucide/svelte/icons/package';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import { registerAgentContext } from '#lib/agent-context.svelte.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import ModpackBrowser from '#lib/components/modpack-browser.svelte';
	import type { CfModpack, ExtraMod, ModpackConfig } from '#lib/types.js';
	import { cn } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const apiBase = $derived(`/api/servers/${encodeURIComponent(data.instance.name)}`);

	let modpack = $state<ModpackConfig | null>(null);
	let active = $state(false);
	let loaded = $state(false);
	let showPicker = $state(false);
	let selectedMod = $state<CfModpack | null>(null);
	let selectedFileId = $state<number | null>(null);
	let installing = $state(false);
	let uploadingManual = $state(false);
	let dragOver = $state(false);
	let extraMods = $state<ExtraMod[]>([]);
	let extraBusy = $state<string | null>(null);
	let deleteExtraTarget = $state<ExtraMod | null>(null);

	async function load() {
		try {
			const res = await fetch(`${apiBase}/modpack`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to load modpack status');
			modpack = body.modpack;
			active = body.active;
			extraMods = body.extraMods ?? [];
			loaded = true;
			if (!modpack) showPicker = true;
		} catch (err) {
			loaded = true;
			toast.error(err instanceof Error ? err.message : 'Failed to load modpack status');
		}
	}

	onMount(() => {
		void load();
		const timer = setInterval(() => {
			const busy = active || modpack?.status === 'pending' || modpack?.status === 'downloading';
			if (busy) void load();
		}, 2000);
		const unregister = registerAgentContext({
			id: 'modpack',
			label: 'Modpack status',
			get: () => {
				if (!loaded) return null;
				return {
					kind: 'modpack',
					label: modpack ? `Modpack: ${modpack.name}` : 'Modpack status',
					text: JSON.stringify({
						modpack: modpack
							? {
									name: modpack.name,
									version: modpack.versionName,
									status: modpack.status,
									error: modpack.error,
									manualRemaining: modpack.manual.filter(
										(entry) => !modpack?.uploaded.includes(entry.fileName)
									).length,
									modCount: modpack.mods.length
								}
							: null,
						extraModCount: extraMods.length
					})
				};
			}
		});
		return () => {
			clearInterval(timer);
			unregister();
		};
	});

	async function install(event: SubmitEvent) {
		event.preventDefault();
		if (!selectedMod || selectedFileId === null) {
			toast.error('Choose a CurseForge modpack and version');
			return;
		}
		installing = true;
		try {
			const res = await fetch(`${apiBase}/modpack`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'install', modId: selectedMod.id, fileId: selectedFileId })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to start modpack install');
			toast.success('Modpack install started — follow progress in the Console.');
			showPicker = false;
			active = true;
			await load();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to start modpack install');
		} finally {
			installing = false;
		}
	}

	function onManualFilesSelected(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		void uploadManualFileList(files);
	}

	async function uploadManualFileList(files: File[]) {
		if (files.length === 0) return;
		uploadingManual = true;
		let uploaded = 0;
		let matched = 0;
		const errors: string[] = [];
		for (const file of files) {
			try {
				const res = await fetch(
					`${apiBase}/modpack/upload?filename=${encodeURIComponent(file.name)}`,
					{ method: 'POST', body: file }
				);
				const body = await res.json();
				if (!res.ok) throw new Error(body.error ?? 'Upload failed');
				if (body.modpack) modpack = body.modpack;
				uploaded += 1;
				if (body.matched) matched += 1;
			} catch (err) {
				errors.push(`${file.name}: ${err instanceof Error ? err.message : 'Upload failed'}`);
			}
		}
		uploadingManual = false;
		if (uploaded > 0) {
			toast.success(
				`Uploaded ${uploaded} file${uploaded === 1 ? '' : 's'} to mods/${
					matched > 0 ? ` — ${matched} matched the manual list` : ''
				}`
			);
			await load();
		}
		for (const message of errors) toast.error(message);
	}

	async function toggleExtraMod(mod: ExtraMod) {
		extraBusy = mod.file;
		try {
			const res = await fetch(`${apiBase}/modpack/mods`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'toggle', file: mod.file })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to update mod');
			if (body.extraMods) extraMods = body.extraMods;
			toast.success(`${mod.enabled ? 'Disabled' : 'Enabled'} ${mod.name}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to update mod');
		} finally {
			extraBusy = null;
		}
	}

	async function confirmDeleteExtra() {
		const target = deleteExtraTarget;
		deleteExtraTarget = null;
		if (!target) return;
		extraBusy = target.file;
		try {
			const res = await fetch(`${apiBase}/modpack/mods`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'delete', file: target.file })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to delete mod');
			if (body.extraMods) extraMods = body.extraMods;
			toast.success(`Deleted ${target.name}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to delete mod');
		} finally {
			extraBusy = null;
		}
	}

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / 1048576).toFixed(1)} MB`;
	}

	const statusVariant = $derived(
		modpack?.status === 'ready'
			? 'default'
			: modpack?.status === 'error'
				? 'destructive'
				: 'secondary'
	);
	const manualRemaining = $derived(
		modpack ? modpack.manual.filter((item) => !modpack?.uploaded.includes(item.fileName)).length : 0
	);

	function isUploaded(fileName: string): boolean {
		return modpack?.uploaded.includes(fileName) ?? false;
	}
</script>

<svelte:window
	ondragover={(event) => event.preventDefault()}
	ondrop={(event) => event.preventDefault()}
/>

<div class="grid gap-6">
	{#if loaded && modpack}
		<Card.Root>
			<Card.Header>
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div class="flex items-start gap-3">
						<PackageIcon class="text-primary mt-0.5 size-5" />
						<div>
							<Card.Title class="flex flex-wrap items-center gap-2">
								<span>{modpack.name || `CurseForge modpack #${modpack.modId}`}</span>
								<Badge variant={statusVariant}>{modpack.status}</Badge>
								{#if modpack.serverPack}
									<Badge variant="outline">server pack</Badge>
								{/if}
							</Card.Title>
							<Card.Description>
								{modpack.versionName || `File ${modpack.fileId}`}
								{#if modpack.installedAt}
									· installed {new Date(modpack.installedAt).toLocaleString()}
								{/if}
							</Card.Description>
						</div>
					</div>
					<div class="flex items-center gap-2">
						<Button size="sm" variant="outline" href={`/servers/${encodeURIComponent(data.instance.name)}/console`}>
							Console logs
						</Button>
						<Button size="sm" variant="outline" onclick={() => (showPicker = !showPicker)}>
							{showPicker ? 'Close picker' : 'Install different version'}
						</Button>
					</div>
				</div>
			</Card.Header>
			{#if modpack.error || active || modpack.status === 'downloading' || modpack.status === 'pending'}
				<Card.Content class="grid gap-2">
					{#if modpack.status === 'downloading' || modpack.status === 'pending' || active}
						<p class="text-muted-foreground text-sm">
							Installing… the server files are being downloaded in the background. Progress is logged in
							the Console.
						</p>
					{/if}
					{#if modpack.error}
						<p class="text-destructive text-sm">{modpack.error}</p>
					{/if}
				</Card.Content>
			{/if}
		</Card.Root>

		{#if modpack.manual.length > 0}
			<Card.Root>
				<Card.Header>
					<Card.Title>Manual downloads</Card.Title>
					<Card.Description>
						These mods cannot be downloaded automatically through the CurseForge API. Download each file
						from CurseForge, then upload the files below — they are stored as
						<code>mods/&lt;file name&gt;</code>.
						{#if manualRemaining > 0}
							· <span class="text-foreground font-medium">{manualRemaining} remaining</span>
						{:else}
							· all uploaded
						{/if}
					</Card.Description>
				</Card.Header>
				<Card.Content class="grid gap-3">
					<div
						role="group"
						aria-label="Upload manually downloaded mod files"
						class={cn(
							'flex flex-wrap items-center gap-3 rounded-md border border-dashed p-3 transition-colors',
							dragOver && 'border-primary bg-primary/10'
						)}
						ondragover={(event) => {
							event.preventDefault();
							dragOver = true;
						}}
						ondragleave={(event) => {
							if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
								dragOver = false;
							}
						}}
						ondrop={(event) => {
							event.preventDefault();
							dragOver = false;
							void uploadManualFileList(Array.from(event.dataTransfer?.files ?? []));
						}}
					>
						<label
							class={cn(
								buttonVariants({ size: 'sm', variant: 'default' }),
								'cursor-pointer',
								uploadingManual && 'pointer-events-none opacity-60'
							)}
						>
							<UploadIcon />
							{uploadingManual ? 'Uploading…' : 'Upload mod files'}
							<input
								type="file"
								class="hidden"
								multiple
								accept=".jar,.zip"
								onchange={onManualFilesSelected}
							/>
						</label>
						<p class="text-muted-foreground text-xs">
							{dragOver
								? 'Drop files to upload them to mods/.'
								: 'Select or drag and drop manually downloaded files. Files whose names match a mod below are marked uploaded.'}
						</p>
					</div>
					<div class="grid gap-2">
					{#each modpack.manual as mod (mod.fileId)}
						<div class="flex flex-wrap items-center gap-3 rounded-md border p-3">
							<div class="min-w-0 flex-1">
								<div class="flex items-center gap-2">
									<span class="truncate text-sm font-medium">{mod.name}</span>
									{#if isUploaded(mod.fileName)}
										<Badge variant="default">
											<CircleCheckIcon />
											Uploaded
										</Badge>
									{/if}
								</div>
								<p class="text-muted-foreground mt-0.5 truncate font-mono text-xs">{mod.fileName}</p>
							</div>
							<Button size="sm" variant="outline" href={mod.url} target="_blank" rel="noopener">
								<ExternalLinkIcon />
								CurseForge
							</Button>
						</div>
					{/each}
					</div>
				</Card.Content>
			</Card.Root>
		{/if}

		<Card.Root>
			<Card.Header>
				<Card.Title>Non-modpack mods</Card.Title>
				<Card.Description>
					Jars in <code>mods/</code> that are not part of this modpack (for example extra mods you
					uploaded or copied into the server). Toggle to enable/disable a mod (renames it to
					<code>.jar.disabled</code>), or delete it.
				</Card.Description>
			</Card.Header>
			<Card.Content class="grid gap-2">
				{#if extraMods.length === 0}
					<p class="text-muted-foreground text-sm">No extra mods in <code>mods/</code>.</p>
				{:else}
					{#each extraMods as mod (mod.file)}
						<div class="flex flex-wrap items-center gap-3 rounded-md border p-3">
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="truncate text-sm font-medium">{mod.name}</span>
									<Badge variant={mod.enabled ? 'default' : 'secondary'}>
										{mod.enabled ? 'Enabled' : 'Disabled'}
									</Badge>
								</div>
								<p class="text-muted-foreground mt-0.5 truncate font-mono text-xs">
									{mod.file} · {formatSize(mod.size)}
								</p>
							</div>
							<div class="flex shrink-0 items-center gap-2">
								<Switch
									checked={mod.enabled}
									disabled={extraBusy === mod.file}
									aria-label={`${mod.enabled ? 'Disable' : 'Enable'} ${mod.name}`}
									onCheckedChange={() => toggleExtraMod(mod)}
								/>
								<Button
									size="icon-sm"
									variant="ghost"
									title="Delete mod"
									disabled={extraBusy === mod.file}
									onclick={() => (deleteExtraTarget = mod)}
								>
									<Trash2Icon />
								</Button>
							</div>
						</div>
					{/each}
				{/if}
			</Card.Content>
		</Card.Root>
	{/if}

	{#if showPicker || (loaded && !modpack)}
		<Card.Root>
			<Card.Header>
				<Card.Title>{modpack ? 'Install a different modpack version' : 'Install a CurseForge modpack'}</Card.Title>
				<Card.Description>
					Browse CurseForge modpacks and pick a version. When the author publishes a server pack for that
					version, the panel downloads the server pack and runs its bundled loader installer; otherwise it
					installs the client manifest pack (overrides + mods). Uses Prism Launcher's public CurseForge
					client key by default; set <code>CURSEFORGE_API_KEY</code> in the panel <code>.env</code> to
					override it.
				</Card.Description>
			</Card.Header>
			<Card.Content>
				<form onsubmit={install} class="grid gap-4">
					<ModpackBrowser bind:selectedMod bind:selectedFileId />
					<div class="flex items-center gap-2">
						<Button type="submit" disabled={installing || !selectedMod || selectedFileId === null}>
							<PackageIcon />
							{installing ? 'Starting…' : modpack ? 'Install this version' : 'Create & install modpack'}
						</Button>
						{#if selectedMod}
							<span class="text-muted-foreground text-xs">
								{selectedMod.name}{selectedFileId !== null ? ` · file ${selectedFileId}` : ' · choose a version'}
							</span>
						{/if}
					</div>
				</form>
			</Card.Content>
		</Card.Root>
	{/if}

	{#if !loaded}
		<p class="text-muted-foreground text-sm">Loading modpack status…</p>
	{/if}
</div>

<AlertDialog.Root
	open={deleteExtraTarget !== null}
	onOpenChange={(open) => !open && (deleteExtraTarget = null)}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete extra mod?</AlertDialog.Title>
			<AlertDialog.Description class="font-mono text-xs">
				{deleteExtraTarget?.file}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={confirmDeleteExtra}>
				Delete
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
