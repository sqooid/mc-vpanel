<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SaveIcon from '@lucide/svelte/icons/save';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { registerAgentContext } from '#lib/agent-context.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { PROPERTY_GROUPS, SCHEMA_KEYS } from '#lib/properties-schema.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const apiBase = $derived(`/api/servers/${encodeURIComponent(data.instance.name)}`);

	let values = $state<Record<string, string>>({});
	let extras = $state<{ key: string; value: string }[]>([]);
	let loading = $state(true);
	let saving = $state(false);
	let loaded = $state(false);

	function applyFile(file: Record<string, string>) {
		const next: Record<string, string> = {};
		for (const group of PROPERTY_GROUPS) {
			for (const field of group.fields) {
				next[field.key] = file[field.key] ?? field.default;
			}
		}
		extras = Object.entries(file)
			.filter(([key]) => !SCHEMA_KEYS.has(key))
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([key, value]) => ({ key, value }));
		values = next;
	}

	async function load() {
		loading = true;
		try {
			const res = await fetch(`${apiBase}/properties`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to load server.properties');
			applyFile(body.properties);
			loaded = true;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to load server.properties');
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void load();
		return registerAgentContext({
			id: 'properties',
			label: 'server.properties',
			get: () => {
				if (!loaded) return null;
				const extra = Object.fromEntries(extras.map((entry) => [entry.key, entry.value]));
				return {
					kind: 'properties',
					label: 'server.properties',
					text: JSON.stringify({ ...values, ...extra }, null, 1)
				};
			}
		});
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			const patch: Record<string, string> = {};
			for (const group of PROPERTY_GROUPS) {
				for (const field of group.fields) {
					patch[field.key] = values[field.key] ?? field.default;
				}
			}
			for (const extra of extras) {
				const key = extra.key.trim();
				if (key && !SCHEMA_KEYS.has(key)) patch[key] = extra.value;
			}
			const res = await fetch(`${apiBase}/properties`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(patch)
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to save server.properties');
			applyFile(body.properties);
			toast.success('server.properties saved');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to save server.properties');
		} finally {
			saving = false;
		}
	}
</script>

<div class="text-muted-foreground mb-4 text-xs">
	Editing <code class="font-mono">server.properties</code>. Changes take effect on the next server start; the
	port is managed in Settings. Stop the server before saving to avoid it overwriting changes on shutdown.
</div>

{#if loading && !loaded}
	<p class="text-muted-foreground text-sm">Loading server.properties…</p>
{:else}
	<form onsubmit={save} class="grid gap-6">
		{#each PROPERTY_GROUPS as group (group.id)}
			<Card.Root>
				<Card.Header>
					<Card.Title>{group.title}</Card.Title>
					<Card.Description>{group.description}</Card.Description>
				</Card.Header>
				<Card.Content class="grid gap-4">
					{#each group.fields as field (field.key)}
						<div class="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
							<div>
								<Label for={`prop-${field.key}`}>{field.label}</Label>
								<p class="text-muted-foreground mt-1 text-xs">{field.description}</p>
							</div>
							<div>
								{#if field.type === 'boolean'}
									<Switch
										id={`prop-${field.key}`}
										checked={values[field.key] === 'true'}
										onCheckedChange={(checked) => (values[field.key] = String(checked))}
									/>
								{:else if field.type === 'select'}
									<Select.Root
										type="single"
										items={field.options ?? []}
										value={values[field.key]}
										onValueChange={(value) => (values[field.key] = String(value ?? ''))}
									>
										<Select.Trigger id={`prop-${field.key}`} class="w-full">
											<Select.Value placeholder="Select…" />
										</Select.Trigger>
										<Select.Content>
											{#each field.options ?? [] as option (option.value)}
												<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
											{/each}
										</Select.Content>
									</Select.Root>
								{:else if field.type === 'number'}
									<Input
										id={`prop-${field.key}`}
										type="number"
										min={field.min}
										max={field.max}
										bind:value={values[field.key]}
									/>
								{:else}
									<Input id={`prop-${field.key}`} bind:value={values[field.key]} />
								{/if}
							</div>
						</div>
					{/each}
				</Card.Content>
			</Card.Root>
		{/each}

		<Card.Root>
			<Card.Header>
				<Card.Title>Other properties</Card.Title>
				<Card.Description>
					Keys in server.properties not covered above (e.g. added by mods or newer versions).
				</Card.Description>
			</Card.Header>
			<Card.Content class="grid gap-2">
				{#each extras as extra, i (i)}
					<div class="flex items-center gap-2">
						<Input class="max-w-xs font-mono text-xs" placeholder="key" bind:value={extra.key} />
						<Input class="flex-1 font-mono text-xs" placeholder="value" bind:value={extra.value} />
						<Button
							type="button"
							size="icon-sm"
							variant="ghost"
							title="Remove property"
							onclick={() => {
								/* property removal is not written; just drop from the form */
								extras = extras.filter((_, index) => index !== i);
							}}
						>
							<Trash2Icon />
						</Button>
					</div>
				{/each}
				<div>
					<Button type="button" size="sm" variant="outline" onclick={() => (extras = [...extras, { key: '', value: '' }])}>
						<PlusIcon />
						Add property
					</Button>
				</div>
			</Card.Content>
		</Card.Root>

		<div class="flex items-center gap-2">
			<Button type="submit" disabled={saving}>
				<SaveIcon />
				{saving ? 'Saving…' : 'Save server.properties'}
			</Button>
			<Button type="button" variant="outline" onclick={() => load()}>
				<RefreshCwIcon />
				Reload
			</Button>
		</div>
	</form>
{/if}
