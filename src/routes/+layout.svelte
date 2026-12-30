<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import { ModeWatcher } from 'mode-watcher';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import ModeToggle from '#lib/components/mode-toggle.svelte';
	import ServerSwitcher from '#lib/components/server-switcher.svelte';
	import { applyAccent } from '#lib/theme.js';
	import { cn } from '#lib/utils.js';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const selectedName = $derived.by(() => {
		const match = /^\/servers\/([^/]+)/.exec(page.url.pathname);
		return match ? decodeURIComponent(match[1]) : null;
	});

	const selectedServer = $derived(data.servers.find((s) => s.name === selectedName) ?? null);

	$effect(() => {
		applyAccent(selectedServer?.accent ?? null);
	});
</script>

<ModeWatcher />

<svelte:head>
	<title>{selectedServer ? `${selectedServer.displayName} · MC Panel` : 'MC Panel'}</title>
</svelte:head>

<div class="bg-background text-foreground flex min-h-svh flex-col">
	<header
		class="bg-card/60 supports-[backdrop-filter]:bg-card/50 sticky top-0 z-40 border-b backdrop-blur"
	>
		<div class="mx-auto flex h-14 w-full max-w-7xl items-center gap-2 px-4">
			<a href="/" class="text-sm font-semibold tracking-tight whitespace-nowrap">MC Panel</a>
			<span class="text-muted-foreground/40">/</span>
			<ServerSwitcher servers={data.servers} current={selectedName} />
			<div class="ml-auto flex items-center gap-1">
				<a
					href="/settings"
					aria-label="Settings"
					title="Settings"
					class={cn(
						'text-muted-foreground hover:text-foreground hover:bg-accent inline-flex size-8 items-center justify-center rounded-md transition-colors',
						page.url.pathname.startsWith('/settings') && 'bg-accent text-foreground'
					)}
				>
					<SettingsIcon class="size-4" />
				</a>
				<ModeToggle />
			</div>
		</div>
	</header>
	<main class="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
		{@render children()}
	</main>
</div>

<Toaster position="bottom-right" />
