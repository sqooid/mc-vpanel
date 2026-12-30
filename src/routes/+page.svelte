<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PowerIcon from '@lucide/svelte/icons/power';
	import ServerIcon from '@lucide/svelte/icons/server';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import CreateServerDialog from '#lib/components/create-server-dialog.svelte';
	import { LOADER_LABELS } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let createOpen = $state(false);
</script>

<div class="mb-6 flex items-start justify-between gap-4">
	<div>
		<h1 class="text-2xl font-semibold tracking-tight">Servers</h1>
		<p class="text-muted-foreground mt-1 text-sm">
			Modded Minecraft server instances managed by this panel.
		</p>
	</div>
	<div class="flex items-center gap-2">
		<Button variant="outline" href="/settings">
			<SettingsIcon />
			Settings
		</Button>
		<Button variant="outline" href="/lifecycle">
			<PowerIcon />
			Lifecycle
		</Button>
		<Button onclick={() => (createOpen = true)}>
			<PlusIcon />
			New server
		</Button>
	</div>
</div>

{#if data.servers.length === 0}
	<Card.Root>
		<Card.Content class="text-muted-foreground flex flex-col items-center gap-3 py-10 text-center text-sm">
			<ServerIcon class="size-8" />
			<p>No server instances yet. Create one to get started.</p>
			<Button variant="outline" onclick={() => (createOpen = true)}>
				<PlusIcon />
				New server
			</Button>
		</Card.Content>
	</Card.Root>
{:else}
	<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
		{#each data.servers as server (server.name)}
			<a href="/servers/{server.name}" class="group block">
				<Card.Root class="hover:border-primary/50 h-full transition-colors">
					<Card.Header>
						<Card.Title class="flex items-center gap-2">
							<span
								class="size-2.5 shrink-0 rounded-full"
								style="background-color: {server.accent}"
							></span>
							<span class="truncate">{server.displayName}</span>
						</Card.Title>
						<Card.Description class="font-mono text-xs">{server.name}</Card.Description>
					</Card.Header>
					<Card.Content>
						<div class="text-muted-foreground flex flex-wrap gap-1.5 text-xs">
							<span class="bg-muted rounded px-1.5 py-0.5">{LOADER_LABELS[server.loader]}</span>
							{#if server.mcVersion}
								<span class="bg-muted rounded px-1.5 py-0.5">{server.mcVersion}</span>
							{/if}
						</div>
					</Card.Content>
				</Card.Root>
			</a>
		{/each}
	</div>
{/if}

<CreateServerDialog bind:open={createOpen} />
