<script lang="ts">
	import { ACCENT_PRESETS, normalizeHex } from '#lib/theme.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { cn } from '#lib/utils.js';

	let { value = $bindable() }: { value: string } = $props();

	let custom = $state('');

	function pick(hex: string) {
		value = hex;
		custom = '';
	}

	function applyCustom() {
		const hex = normalizeHex(custom);
		if (hex) value = hex;
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	{#each ACCENT_PRESETS as preset (preset.hex)}
		<button
			type="button"
			title={preset.name}
			aria-label={preset.name}
			aria-pressed={value === preset.hex}
			class={cn(
				'size-6 rounded-full border transition',
				value === preset.hex ? 'ring-ring ring-2 ring-offset-2 ring-offset-background' : 'hover:scale-110'
			)}
			style="background-color: {preset.hex}"
			onclick={() => pick(preset.hex)}
		></button>
	{/each}
	<div class="flex items-center gap-1.5">
		<input
			type="color"
			class="size-6 cursor-pointer rounded border bg-transparent p-0"
			value={value}
			oninput={(e) => (value = e.currentTarget.value)}
		/>
		<Input
			class="h-7 w-24 font-mono text-xs"
			placeholder="#hex"
			bind:value={custom}
			onkeydown={(e) => e.key === 'Enter' && applyCustom()}
			onblur={applyCustom}
		/>
	</div>
</div>
