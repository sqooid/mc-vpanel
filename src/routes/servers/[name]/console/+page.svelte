<script lang="ts">
	import ServerConsole from '#lib/components/server-console.svelte';
	import ServerMetrics from '#lib/components/server-metrics.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<div class="grid gap-3">
	<ServerMetrics name={data.instance.name} />
	<ServerConsole name={data.instance.name} />
</div>
