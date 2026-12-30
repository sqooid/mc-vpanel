<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import FileIcon from '@lucide/svelte/icons/file-text';
	import FilePlusIcon from '@lucide/svelte/icons/file-plus';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import FolderPlusIcon from '@lucide/svelte/icons/folder-plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SaveIcon from '@lucide/svelte/icons/save';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { registerAgentContext } from '#lib/agent-context.svelte.js';
	import FileEditor from '#lib/components/file-editor.svelte';
	import type { FileEntry } from '#lib/types.js';
	import { cn } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const name = $derived(data.instance.name);
	const apiBase = $derived(`/api/servers/${encodeURIComponent(name)}`);

	let currentDir = $state('');
	let entries = $state<FileEntry[]>([]);
	let listLoading = $state(false);

	let selectedPath = $state<string | null>(null);
	let content = $state('');
	let savedContent = $state('');
	let saving = $state(false);
	const dirty = $derived(selectedPath !== null && content !== savedContent);
	const crumbs = $derived(currentDir ? currentDir.split('/') : []);

	let createOpen = $state(false);
	let createMode = $state<'file' | 'dir'>('file');
	let createName = $state('');
	let renameTarget = $state<FileEntry | null>(null);
	let renameName = $state('');
	let deleteTarget = $state<FileEntry | null>(null);
	let discardTarget = $state<string | null>(null);
	let uploadInput: HTMLInputElement | undefined = $state();

	function join(dir: string, file: string): string {
		return dir ? `${dir}/${file}` : file;
	}

	async function refresh(dir = currentDir) {
		listLoading = true;
		try {
			const res = await fetch(`${apiBase}/files?path=${encodeURIComponent(dir)}`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to list files');
			currentDir = body.path;
			entries = body.entries;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to list files');
		} finally {
			listLoading = false;
		}
	}

	async function loadFile(filePath: string) {
		try {
			const res = await fetch(`${apiBase}/files/content?path=${encodeURIComponent(filePath)}`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to open file');
			selectedPath = filePath;
			content = body.content;
			savedContent = body.content;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to open file');
		}
	}

	function requestOpen(filePath: string) {
		if (selectedPath === filePath) return;
		if (dirty) {
			discardTarget = filePath;
			return;
		}
		void loadFile(filePath);
	}

	function confirmDiscard() {
		const target = discardTarget;
		discardTarget = null;
		if (target) void loadFile(target);
	}

	async function save() {
		if (!selectedPath || saving) return;
		saving = true;
		try {
			const res = await fetch(`${apiBase}/files/content`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ path: selectedPath, content })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to save');
			savedContent = content;
			toast.success(`Saved ${selectedPath.split('/').pop()}`);
			void refresh();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to save');
		} finally {
			saving = false;
		}
	}

	function openCreate(mode: 'file' | 'dir') {
		createMode = mode;
		createName = '';
		createOpen = true;
	}

	async function submitCreate(event: SubmitEvent) {
		event.preventDefault();
		const fileName = createName.trim();
		if (!fileName) return;
		const target = join(currentDir, fileName);
		try {
			const res =
				createMode === 'dir'
					? await fetch(`${apiBase}/files`, {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ action: 'mkdir', path: target })
						})
					: await fetch(`${apiBase}/files/content`, {
							method: 'PUT',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ path: target, content: '' })
						});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Failed to create');
			createOpen = false;
			await refresh();
			if (createMode === 'file') await loadFile(target);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to create');
		}
	}

	function openRename(entry: FileEntry) {
		renameTarget = entry;
		renameName = entry.name;
	}

	async function submitRename(event: SubmitEvent) {
		event.preventDefault();
		if (!renameTarget || !renameName.trim()) return;
		const entry = renameTarget;
		const parent = entry.path.includes('/')
			? entry.path.slice(0, entry.path.lastIndexOf('/'))
			: '';
		const target = join(parent, renameName.trim());
		try {
			const res = await fetch(`${apiBase}/files`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'rename', from: entry.path, to: target })
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Rename failed');
			if (selectedPath === entry.path) {
				selectedPath = target;
			} else if (selectedPath?.startsWith(`${entry.path}/`)) {
				selectedPath = target + selectedPath.slice(entry.path.length);
			}
			renameTarget = null;
			await refresh();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Rename failed');
		}
	}

	async function confirmDelete() {
		const entry = deleteTarget;
		deleteTarget = null;
		if (!entry) return;
		try {
			const res = await fetch(`${apiBase}/files?path=${encodeURIComponent(entry.path)}`, {
				method: 'DELETE'
			});
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Delete failed');
			if (
				selectedPath === entry.path ||
				(selectedPath !== null && selectedPath.startsWith(`${entry.path}/`))
			) {
				selectedPath = null;
				content = '';
				savedContent = '';
			}
			toast.success(`Deleted ${entry.name}`);
			await refresh();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Delete failed');
		}
	}

	async function onUpload(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		if (files.length === 0) return;
		let uploaded = 0;
		for (const file of files) {
			const target = join(currentDir, file.name);
			try {
				const res = await fetch(`${apiBase}/files/upload?path=${encodeURIComponent(target)}`, {
					method: 'POST',
					body: file
				});
				const body = await res.json();
				if (!res.ok) throw new Error(body.error ?? 'Upload failed');
				uploaded += 1;
			} catch (err) {
				toast.error(`${file.name}: ${err instanceof Error ? err.message : 'Upload failed'}`);
			}
		}
		if (uploaded > 0) {
			toast.success(`Uploaded ${uploaded} file${uploaded === 1 ? '' : 's'}`);
			await refresh();
		}
	}

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / 1048576).toFixed(1)} MB`;
	}

	onMount(() => {
		void refresh('');
		return registerAgentContext({
			id: 'files',
			label: 'Open file',
			get: () => {
				if (!selectedPath) return null;
				return {
					kind: 'file',
					label: `File: ${selectedPath}${dirty ? ' (unsaved)' : ''}`,
					text: `Directory: ${currentDir || '/'}\nFile: ${selectedPath}${
						dirty ? ' (unsaved changes in editor)' : ''
					}\n\n${content.slice(0, 12000)}`
				};
			}
		});
	});
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(260px,320px)_1fr]">
	<Card.Root class="flex min-h-[calc(100svh-16rem)] flex-col">
		<Card.Header class="gap-3">
			<div class="flex items-center justify-between gap-2">
				<Card.Title class="text-base">Files</Card.Title>
				<div class="flex items-center gap-0.5">
					<Button size="icon-xs" variant="ghost" title="New file" onclick={() => openCreate('file')}>
						<FilePlusIcon />
					</Button>
					<Button size="icon-xs" variant="ghost" title="New folder" onclick={() => openCreate('dir')}>
						<FolderPlusIcon />
					</Button>
					<Button size="icon-xs" variant="ghost" title="Upload files" onclick={() => uploadInput?.click()}>
						<UploadIcon />
					</Button>
					<Button size="icon-xs" variant="ghost" title="Refresh" onclick={() => refresh()}>
						<RefreshCwIcon />
					</Button>
				</div>
			</div>
			<nav class="text-muted-foreground flex flex-wrap items-center gap-0.5 font-mono text-xs">
				<button type="button" class="hover:text-foreground cursor-pointer" onclick={() => refresh('')}>
					/
				</button>
				{#each crumbs as crumb, i (i)}
					<button
						type="button"
						class="hover:text-foreground cursor-pointer"
						onclick={() => refresh(crumbs.slice(0, i + 1).join('/'))}
					>
						{crumb}
					</button>
					{#if i < crumbs.length - 1}<span>/</span>{/if}
				{/each}
			</nav>
		</Card.Header>
		<Card.Content class="min-h-0 flex-1 overflow-y-auto p-2">
			<input bind:this={uploadInput} type="file" multiple class="hidden" onchange={onUpload} />
			{#if listLoading && entries.length === 0}
				<p class="text-muted-foreground p-3 text-xs">Loading…</p>
			{:else if entries.length === 0}
				<p class="text-muted-foreground p-3 text-xs">Empty directory</p>
			{:else}
				<ul class="space-y-0.5">
					{#each entries as entry (entry.path)}
						<li>
							<div
								class={cn(
									'group flex items-center gap-1 rounded px-2 py-1.5 text-sm',
									selectedPath === entry.path ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'
								)}
							>
								<button
									type="button"
									class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
									onclick={() => (entry.type === 'dir' ? refresh(entry.path) : requestOpen(entry.path))}
								>
									{#if entry.type === 'dir'}
										<FolderIcon class="text-primary size-4 shrink-0" />
									{:else}
										<FileIcon class="text-muted-foreground size-4 shrink-0" />
									{/if}
									<span class="truncate">{entry.name}</span>
								</button>
								<span class="text-muted-foreground shrink-0 font-mono text-[10px] group-hover:hidden">
									{entry.type === 'file' ? formatSize(entry.size) : ''}
								</span>
								<div class="hidden shrink-0 items-center gap-0.5 group-hover:flex">
									{#if entry.type === 'file'}
										<Button
											size="icon-xs"
											variant="ghost"
											title="Download"
											href={`${apiBase}/files/download?path=${encodeURIComponent(entry.path)}`}
										>
											<DownloadIcon />
										</Button>
									{/if}
									<Button size="icon-xs" variant="ghost" title="Rename" onclick={() => openRename(entry)}>
										<PencilIcon />
									</Button>
									<Button size="icon-xs" variant="ghost" title="Delete" onclick={() => (deleteTarget = entry)}>
										<Trash2Icon />
									</Button>
								</div>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</Card.Content>
	</Card.Root>

	<Card.Root class="flex min-h-[calc(100svh-16rem)] min-w-0 flex-col overflow-hidden">
		{#if selectedPath === null}
			<Card.Content class="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm">
				<FileIcon class="size-8" />
				<p>Select a file to view or edit.</p>
			</Card.Content>
		{:else}
			<Card.Header class="gap-2 border-b">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex min-w-0 items-center gap-2">
						<Card.Title class="truncate font-mono text-sm">{selectedPath}</Card.Title>
						{#if dirty}
							<Badge variant="outline" class="text-primary border-primary/40 shrink-0">Unsaved</Badge>
						{/if}
					</div>
					<div class="flex shrink-0 items-center gap-1.5">
						<Button
							size="sm"
							variant="outline"
							href={`${apiBase}/files/download?path=${encodeURIComponent(selectedPath)}`}
						>
							<DownloadIcon />
							Download
						</Button>
						<Button size="sm" disabled={!dirty || saving} onclick={save}>
							<SaveIcon />
							{saving ? 'Saving…' : 'Save'}
						</Button>
					</div>
				</div>
			</Card.Header>
			<Card.Content class="min-h-0 flex-1 p-0">
				<FileEditor
					path={selectedPath}
					{content}
					onchange={(value) => (content = value)}
					onsave={save}
				/>
			</Card.Content>
		{/if}
	</Card.Root>
</div>

<Dialog.Root bind:open={createOpen}>
	<Dialog.Content class="sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>{createMode === 'dir' ? 'New folder' : 'New file'}</Dialog.Title>
			<Dialog.Description>
				Will be created in <code>/{currentDir}</code>.
			</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submitCreate} class="grid gap-4">
			<div class="grid gap-1.5">
				<Label for="create-name">Name</Label>
				<Input id="create-name" bind:value={createName} required />
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit">{createMode === 'dir' ? 'Create folder' : 'Create file'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={renameTarget !== null} onOpenChange={(open) => !open && (renameTarget = null)}>
	<Dialog.Content class="sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>Rename</Dialog.Title>
			<Dialog.Description class="font-mono text-xs">{renameTarget?.path}</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submitRename} class="grid gap-4">
			<div class="grid gap-1.5">
				<Label for="rename-name">New name</Label>
				<Input id="rename-name" bind:value={renameName} required />
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit">Rename</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={deleteTarget !== null} onOpenChange={(open) => !open && (deleteTarget = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete "{deleteTarget?.name}"?</AlertDialog.Title>
			<AlertDialog.Description>
				{deleteTarget?.type === 'dir'
					? 'This deletes the folder and everything inside it.'
					: 'This deletes the file from the server directory.'}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={confirmDelete}>Delete</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root open={discardTarget !== null} onOpenChange={(open) => !open && (discardTarget = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Discard unsaved changes?</AlertDialog.Title>
			<AlertDialog.Description>
				{selectedPath} has unsaved changes that will be lost.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={confirmDiscard}>Discard</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
