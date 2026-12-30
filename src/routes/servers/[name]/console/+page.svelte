<script lang="ts">
	import ServerConsole from '#lib/components/server-console.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<ServerConsole name={data.instance.name} />
