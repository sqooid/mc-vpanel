<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import type { ServerStatus } from '#lib/types.js';

	let { status }: { status: ServerStatus } = $props();

	const meta = {
		stopped: { label: 'Stopped', variant: 'secondary' },
		starting: { label: 'Starting', variant: 'outline' },
		running: { label: 'Running', variant: 'default' },
		stopping: { label: 'Stopping', variant: 'outline' },
		crashed: { label: 'Crashed', variant: 'destructive' }
	} as const;
</script>

<Badge variant={meta[status].variant}>{meta[status].label}</Badge>
