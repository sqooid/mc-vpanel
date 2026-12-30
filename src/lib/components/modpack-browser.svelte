<script lang="ts">
	import { onMount } from 'svelte';
	import CheckIcon from '@lucide/svelte/icons/check';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import type { CfModpack, CfModpackFile } from '#lib/types.js';
	import { cn } from '#lib/utils.js';

	let {
		selectedMod = $bindable<CfModpack | null>(null),
		selectedFileId = $bindable<number | null>(null)
	}: {
		selectedMod?: CfModpack | null;
		selectedFileId?: number | null;
	} = $props();

	let query = $state('');
	let results = $state<CfModpack[]>([]);
	let searching = $state(false);
	let error = $state<string | null>(null);
	let files = $state<CfModpackFile[]>([]);
	let loadingFiles = $state(false);
	let filesError = $state<string | null>(null);
	let filesModId: number | null = null;

	function formatCount(n: number): string {
		if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
		if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
		return String(n);
	}

	async function search(q: string = query) {
		searching = true;
		error = null;
		try {
			const res = await fetch(`/api/curseforge/search?q=${encodeURIComponent(q.trim())}`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Search failed');
			results = body.items;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Search failed';
			results = [];
		} finally {
			searching = false;
		}
	}

	async function selectMod(mod: CfModpack) {
		selectedMod = mod;
		selectedFileId = null;
		if (filesModId === mod.id) return;
		filesModId = mod.id;
		files = [];
		filesError = null;
		loadingFiles = true;
		try {
			const res = await fetch(`/api/curseforge/mods/${mod.id}/files`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to load versions');
			files = body.items;
		} catch (err) {
			filesError = err instanceof Error ? err.message : 'Failed to load versions';
		} finally {
			loadingFiles = false;
		}
	}

	function mcVersions(file: CfModpackFile): string[] {
		return file.gameVersions.filter((v) => /^\d+\.\d/.test(v));
	}

	function releaseLabel(releaseType: number): string {
		return releaseType === 1 ? 'Release' : releaseType === 2 ? 'Beta' : 'Alpha';
	}

	function formatDate(iso: string): string {
		if (!iso) return '';
		return new Date(iso).toLocaleDateString();
	}

	onMount(() => {
		void search('');
	});
</script>

<div class="grid min-w-0 gap-3">
	<form
		class="flex items-center gap-2"
		onsubmit={(event) => {
			event.preventDefault();
			void search();
		}}
	>
		<Input placeholder="Search CurseForge modpacks…" bind:value={query} />
		<Button type="submit" variant="outline" disabled={searching}>
			<SearchIcon />
			Search
		</Button>
	</form>

	{#if error}
		<p class="text-destructive text-xs">{error}</p>
	{/if}

	{#if searching && results.length === 0}
		<div class="grid gap-2">
			<Skeleton class="h-12 w-full" />
			<Skeleton class="h-12 w-full" />
		</div>
	{:else if results.length > 0}
		<div class="grid max-h-52 min-w-0 gap-1 overflow-x-hidden overflow-y-auto rounded-md border p-1">
			{#each results as mod (mod.id)}
				<button
					type="button"
					class={cn(
						'flex w-full min-w-0 cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-left transition-colors',
						selectedMod?.id === mod.id
							? 'bg-primary/15 text-foreground ring-primary/50 ring-1 ring-inset'
							: 'hover:bg-muted'
					)}
					onclick={() => selectMod(mod)}
				>
					{#if mod.logoUrl}
						<img src={mod.logoUrl} alt="" class="size-8 shrink-0 rounded" />
					{:else}
						<div class="bg-muted size-8 shrink-0 rounded"></div>
					{/if}
					<div class="min-w-0 flex-1">
						<div class="text-sm font-medium break-words">{mod.name}</div>
						<div class="text-muted-foreground text-xs break-words whitespace-normal">
							{mod.summary}
						</div>
					</div>
					{#if selectedMod?.id === mod.id}
						<CheckIcon class="text-primary size-4 shrink-0" />
					{/if}
					<span class="text-muted-foreground shrink-0 text-[10px]">
						{formatCount(mod.downloadCount)}
					</span>
				</button>
			{/each}
		</div>
	{/if}

	{#if selectedMod}
		<div class="grid min-w-0 gap-2">
			<div class="text-sm font-medium break-words">
				Versions of {selectedMod.name}
				{#if loadingFiles}
					<span class="text-muted-foreground text-xs">(loading…)</span>
				{/if}
			</div>
			{#if filesError}
				<p class="text-destructive text-xs">{filesError}</p>
			{:else if !loadingFiles && files.length === 0}
				<p class="text-muted-foreground text-xs">No files found for this modpack.</p>
			{:else}
				<div class="grid max-h-44 min-w-0 gap-1 overflow-x-hidden overflow-y-auto rounded-md border p-1">
					{#each files as file (file.id)}
						<button
							type="button"
							class={cn(
								'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors',
								selectedFileId === file.id
									? 'bg-primary/15 text-foreground ring-primary/50 ring-1 ring-inset'
									: 'hover:bg-muted'
							)}
							onclick={() => (selectedFileId = file.id)}
						>
							<span class="min-w-0 flex-1 truncate">{file.displayName}</span>
							<span class="text-muted-foreground hidden max-w-28 shrink-0 truncate text-[10px] sm:inline-block">
								{mcVersions(file).slice(0, 3).join(', ')}
							</span>
							{#if file.serverPackFileId !== null}
								<span
									class="text-primary shrink-0 text-[10px] font-medium"
									title="Installs the server pack published with this version"
								>
									server pack
								</span>
							{/if}
							<Badge variant="outline" class="shrink-0 text-[10px]">
								{releaseLabel(file.releaseType)}
							</Badge>
							<span class="text-muted-foreground shrink-0 text-[10px]">
								{formatDate(file.fileDate)}
							</span>
							{#if selectedFileId === file.id}
								<CheckIcon class="text-primary size-4 shrink-0" />
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
