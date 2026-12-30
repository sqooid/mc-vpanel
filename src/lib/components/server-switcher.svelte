<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { LOADER_LABELS, type ServerSummary } from '#lib/types.js';

	let { servers, current }: { servers: ServerSummary[]; current: string | null } = $props();

	const active = $derived(servers.find((s) => s.name === current) ?? null);

	// Keep the user on the same section (console, files, ...) when switching servers.
	const section = $derived.by(() => {
		const match = /^\/servers\/[^/]+(\/.*)?$/.exec(page.url.pathname);
		return match?.[1] ?? '';
	});

	function select(name: string) {
		goto(`/servers/${encodeURIComponent(name)}${section}`);
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button variant="ghost" size="sm" class="max-w-56 gap-2 px-2" {...props}>
				<span
					class="size-2.5 shrink-0 rounded-full"
					style="background-color: {active?.accent ?? 'var(--muted-foreground)'}"
				></span>
				<span class="truncate font-medium">{active?.displayName ?? 'Select server'}</span>
				<ChevronsUpDownIcon class="text-muted-foreground size-3.5!" />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content class="w-64" align="start">
		<DropdownMenu.Label>Servers</DropdownMenu.Label>
		{#if servers.length === 0}
			<div class="text-muted-foreground px-2 py-1.5 text-sm">No servers yet</div>
		{/if}
		{#each servers as server (server.name)}
			<DropdownMenu.Item onSelect={() => select(server.name)}>
				<span
					class="size-2.5 shrink-0 rounded-full"
					style="background-color: {server.accent}"
				></span>
				<span class="flex-1 truncate">{server.displayName}</span>
				<span class="text-muted-foreground text-xs">
					{LOADER_LABELS[server.loader]}{server.mcVersion ? ` ${server.mcVersion}` : ''}
				</span>
				{#if server.name === current}
					<CheckIcon class="size-4" />
				{/if}
			</DropdownMenu.Item>
		{/each}
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => goto('/')}>
			<PlusIcon class="size-4" />
			<span>All servers / new</span>
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
