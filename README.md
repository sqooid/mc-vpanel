# MC Panel

Web UI for managing modded Minecraft servers. SvelteKit + Bun + shadcn-svelte (Tailwind v4), server-side code runs on Node (`@sveltejs/adapter-node`).

## Development

```sh
bun install
bun run dev --host        # dev server (default :5173)
bun run check             # svelte-check
bun run build && bun run start   # production build + node build/
```

## Layout

```
panel/                     this app
../servers/<name>/         one directory per server instance (default; override with MC_SERVERS_DIR)
../servers/<name>/panel.json  per-instance panel config (loader, versions, port, memory, theme, restarts, backups)
src/lib/types.ts           shared config/types (ServerConfig, ServerInstance, Loader, ...)
src/lib/theme.ts           accent presets, per-server CSS variables, contrast
src/lib/server/paths.ts    resolved directories + JAVA_BIN
src/lib/server/instances.ts instance registry: list/read/create/update/delete
src/routes/api/            REST endpoints (json)
src/routes/servers/[name]/ per-server pages (theme accent applied by layout)
src/lib/components/ui/     shadcn-svelte components
```

## Environment (.env)

Copy `.env.example` to `.env`:

- `MC_SERVERS_DIR` — root of server instances, default `../servers` relative to the panel directory
- `JAVA_BIN` — Java executable, default `java`
- `CURSEFORGE_API_KEY` — for the CurseForge modpack browser (needs an API key from console.curseforge.com)

`@sveltejs/adapter-node` also reads `PORT`, `HOST`, `ORIGIN`.

## Planned features

- [x] Foundation: SvelteKit + Bun + shadcn-svelte, instance registry, server dropdown (top left), light/dark/system mode, per-server accent color, create/edit/delete instances
- [ ] Server console (process manager, live log stream, command input)
- [ ] Automatic Forge/NeoForge/Fabric/vanilla server jar download + install
- [ ] Online file browser and Monaco-style text editor
- [ ] `server.properties` form UI
- [ ] CurseForge modpack browser with manual-download links + upload for restricted mods
- [ ] Backups (manual, cron, on startup, on shutdown) with retention
- [ ] Automatic restart on crash + scheduled restarts
