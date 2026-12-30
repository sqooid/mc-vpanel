<script lang="ts">
	import { page } from '$app/state';
	import ServerAgent from '#lib/components/server-agent.svelte';
	import ServerControls from '#lib/components/server-controls.svelte';
	import { cn } from '#lib/utils.js';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const sections = [
		{ href: 'console', label: 'Console' },
		{ href: 'files', label: 'Files' },
		{ href: 'properties', label: 'server.properties' },
		{ href: 'backups', label: 'Backups' },
		{ href: 'modpacks', label: 'Modpacks' },
		{ href: 'settings', label: 'Settings' }
	];

	const base = $derived(`/servers/${encodeURIComponent(data.instance.name)}`);
	const currentSection = $derived(page.url.pathname.split('/')[3] ?? '');
</script>

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
	<div class="flex items-baseline gap-2">
		<h1 class="text-xl font-semibold tracking-tight">{data.instance.config.displayName}</h1>
		<span class="text-muted-foreground font-mono text-xs">{data.instance.name}</span>
	</div>
	<ServerControls name={data.instance.name} />
</div>

<nav class="text-muted-foreground mb-6 flex gap-4 border-b text-sm">
	{#each sections as section (section.href)}
		<a
			href="{base}/{section.href}"
			class={cn(
				'-mb-px border-b-2 px-1 pb-2 transition-colors',
				currentSection === section.href
					? 'border-primary text-foreground font-medium'
					: 'hover:text-foreground border-transparent'
			)}
		>
			{section.label}
		</a>
	{/each}
</nav>

<ServerAgent name={data.instance.name} />

{@render children()}
