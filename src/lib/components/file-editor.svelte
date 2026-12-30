<script lang="ts">
	import { untrack } from 'svelte';
	import { basicSetup } from 'codemirror';
	import { EditorState } from '@codemirror/state';
	import { EditorView, keymap } from '@codemirror/view';
	import { oneDark } from '@codemirror/theme-one-dark';
	import { mode } from 'mode-watcher';
	import { languageForPath } from '#lib/codemirror-lang.js';

	let {
		path,
		content,
		onchange,
		onsave,
		readonly = false
	}: {
		path: string;
		content: string;
		onchange: (value: string) => void;
		onsave?: () => void;
		readonly?: boolean;
	} = $props();

	let host: HTMLDivElement | undefined = $state();
	let view: EditorView | undefined;
	let lastEmitted: string | undefined;

	const monotone = { fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace' };

	const lightTheme = EditorView.theme(
		{
			'&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--background)', color: 'var(--foreground)' },
			'&.cm-focused': { outline: 'none' },
			'.cm-scroller': { overflow: 'auto', fontFamily: monotone.fontFamily },
			'.cm-gutters': {
				backgroundColor: 'var(--background)',
				borderRight: '1px solid var(--border)',
				color: 'var(--muted-foreground)'
			},
			'.cm-activeLine': { backgroundColor: 'color-mix(in oklch, var(--accent) 60%, transparent)' },
			'.cm-activeLineGutter': { backgroundColor: 'transparent' },
			'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
				backgroundColor: 'color-mix(in oklch, var(--primary) 25%, transparent)'
			},
			'.cm-cursor': { borderLeftColor: 'var(--foreground)' }
		},
		{ dark: false }
	);

	const darkChrome = EditorView.theme(
		{
			'&': { height: '100%', fontSize: '13px' },
			'&.cm-focused': { outline: 'none' },
			'.cm-scroller': { overflow: 'auto', fontFamily: monotone.fontFamily }
		},
		{ dark: true }
	);

	const dark = $derived.by(() => {
		const pref = mode.current;
		if (pref === 'dark') return true;
		if (pref === 'light') return false;
		return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
	});

	$effect(() => {
		if (!host) return;
		const isDark = dark;
		const filePath = path;
		const initial = untrack(() => content);
		const readOnly = untrack(() => readonly);
		const editor = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: initial,
				extensions: [
					basicSetup,
					languageForPath(filePath),
					EditorView.lineWrapping,
					EditorState.readOnly.of(readOnly),
					keymap.of([
						{
							key: 'Mod-s',
							preventDefault: true,
							run: () => {
								onsave?.();
								return true;
							}
						}
					]),
					...(isDark ? [oneDark, darkChrome] : [lightTheme]),
					EditorView.updateListener.of((update) => {
						if (update.docChanged) {
							const value = update.state.doc.toString();
							lastEmitted = value;
							onchange(value);
						}
					})
				]
			})
		});
		view = editor;
		return () => {
			editor.destroy();
			if (view === editor) view = undefined;
		};
	});

	// Push external content changes (reload, file switch handled by key) into the editor.
	$effect(() => {
		const external = content;
		if (!view) return;
		if (external === lastEmitted) return;
		if (external === view.state.doc.toString()) return;
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: external } });
	});
</script>

<div bind:this={host} class="h-full min-h-0 w-full overflow-hidden"></div>
