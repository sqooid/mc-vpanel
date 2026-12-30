# MC Panel

Web UI for managing modded Minecraft servers. SvelteKit + Bun + shadcn-svelte (Tailwind v4); the production server runs on Node via `@sveltejs/adapter-node`.

## Development

```sh
bun install
bun run dev --host        # dev server (default :5173)
bun run check             # svelte-check
bun run build && bun run start   # production build, served from build/ (loads .env)
```

Java is required to run servers (`java` on PATH or `JAVA_BIN`, or per-server `javaPath` in Settings).

## Environment (.env)

Copy `.env.example` to `.env` (loaded by both `vite dev` and the built server):

- `MC_SERVERS_DIR` — root of server instances, default `../servers` relative to the panel directory
- `JAVA_BIN` — Java executable, default `java`
- `CURSEFORGE_API_KEY` — optional override for the CurseForge API key. By default the panel uses the same approach as Prism Launcher: Prism's publicly published client API key (from its CMakeLists.txt) with the `x-api-key` header on both `api.curseforge.com` and `forgecdn.net` downloads. If a configured key is rejected with 403, the panel retries with the built-in Prism key. (CurseForge's terms note Prism's key is issued specifically for Prism Launcher — for a long-term/public deployment, apply for your own key at https://docs.curseforge.com/rest-api.)

## Layout

```
panel/                              this app
../servers/<name>/                  one directory per server instance
../servers/<name>/panel.json        per-instance panel config (loader, versions, port, memory, theme, restarts, backups, modpack)
src/lib/types.ts                    shared config/types
src/lib/theme.ts                    accent presets, per-server CSS variables, contrast
src/lib/server/instances.ts         instance registry: list/read/create/update/delete
src/lib/server/process.ts           process manager: start/stop/restart, console ring buffer, SSE, crash auto-restart, pid files
src/lib/server/jars.ts              server jar/installer download for vanilla, Fabric, Forge, NeoForge
src/lib/server/properties.ts        server.properties parse/serialize (port synced from panel config on start)
src/lib/server/files.ts             safe file browser/editor/upload/download operations
src/lib/server/backups.ts           tar.gz backups, retention, cron (croner), startup/shutdown hooks
src/lib/server/detect.ts            metadata detection for server directories dropped into the servers dir
src/lib/server/settings.ts          global panel settings (panel-settings.json, 0600, gitignored)
src/lib/server/openai.ts            OpenAI-compatible endpoint connectivity test
src/lib/server/curseforge.ts        CurseForge API client (modpack search, files, download URLs)
src/lib/server/modpack.ts           modpack installer: server pack (extract + bundled installer) or manifest -> overrides + mods, manual-download list
src/lib/server/systemd.ts           user-level systemd unit management (mc-panel.service)
src/routes/api/                     REST + SSE endpoints
src/routes/servers/[name]/         per-server pages: console, files, properties, backups, modpacks, settings
src/routes/lifecycle/               panel systemd service + per-server auto-start
src/routes/settings/                global settings: metrics refresh interval, OpenAI-compatible endpoint
src/lib/components/ui/              shadcn-svelte components
```

## Features

- **Multiple instances**: subdirectories under `../servers/` (or `MC_SERVERS_DIR`), create/edit/delete from the UI; top-left dropdown switches instances and keeps the current tab. Directories placed manually into the servers folder are detected automatically (on page load and a 10 s background scan) and imported with a generated `panel.json` — loader/Minecraft/loader version, port and memory are detected from `libraries/` (Forge/NeoForge/Fabric), logs, bundled installer names, `server.properties` and `user_jvm_args.txt`/`run.sh`.
- **Global settings**: `/settings` (also gear icon in the header) — metrics refresh interval (1–60 s, default 3 s) and an OpenAI-compatible endpoint (base URL, API key, model) for agent debugging/management, with a connection test (`/models`, falling back to a minimal `/chat/completions` call). The API key lives in gitignored `panel-settings.json` (mode 0600) and is never returned to the browser.
- **Theming**: light/dark/system mode; per-instance accent color (preset swatches or custom hex) applied to the whole UI.
- **Console**: live SSE log stream with log level coloring and a scroll-to-bottom button, command input with history, Start/Stop/Restart controls and live status, and a metrics bar: CPU %, RAM (RSS) vs Xmx, instance storage and free disk, last startup time, last stop time, and uptime (polled from `/proc` and `statfs` every 3 s by default — configurable in global settings; storage cached 30 s).
- **Server jars**: automatic download/install for vanilla (Mojang manifest), Fabric (Fabric installer CLI), Forge and NeoForge (installers, `unix_args.txt` / legacy jar / `run.sh`).
- **Automatic restarts**: restarts on unexpected exit with configurable delay, crash window and max crashes; countdown shown in the controls.
- **Backups**: manual "Backup now", cron schedule (5-field cron via croner), before-startup and after-shutdown backups, retention count, download/delete. Archives `tar.gz` of worlds/mods/configs; skips `libraries`, `logs`, `cache`, `backups`.
- **Files**: directory browser, upload/download, rename/delete/mkdir, and a VS Code-style CodeMirror editor (syntax highlighting for json/js/xml/properties/toml/yaml/sh, Ctrl+S save, dark/light aware).
- **server.properties**: grouped form UI for common settings (gameplay, world, network, whitelist, RCON...), plus editable "other properties" for unknown/modded keys; the port is managed from Settings.
- **Modpacks**: CurseForge modpack browser during server creation (and from the Modpacks tab). When the selected version has a CurseForge server pack (`serverPackFileId`), the panel downloads the **server pack** instead of the client pack, extracts it into the server directory, sets the panel port, and runs the bundled loader installer (`--installServer`). Otherwise it downloads the client manifest pack, extracts overrides, derives loader/Minecraft version from the manifest, and downloads mods automatically (with `x-api-key` on forgecdn.net downloads); mods without a CurseForge download URL are looked up on Modrinth by SHA1 like Prism Launcher's blocked-mod fallback, and anything still unresolved is listed with CurseForge links and one upload field for the downloaded files (stored into `mods/<filename>`, matching files marked uploaded; drag & drop supported). Reinstalling a different version removes the previously installed modpack mods first. Jars in `mods/` that are not part of the modpack appear in a "Non-modpack mods" list on the same page where they can be enabled/disabled (`.jar.disabled`) or deleted.
- **Server agent**: embedded assistant (pi coding agent SDK, `@earendil-works/pi-coding-agent`) using the OpenAI-compatible endpoint from global settings. A floating bubble lives on every server page with a page-context registry: route/page state, current text selection, server metrics, console tail, active file, server.properties and modpack status are attached as chips (toggleable) to each message; pages register providers automatically. The agent gets only domain tools (`get_server_state`, `get_metrics`, `read_logs`, `list_files`, `read_file`, `get_properties`, `list_backups`, `create_backup`, `send_console_command`, `server_action`, `update_properties`, `write_file`) — built-in coding tools (`bash`, `read`, `write`, `edit`) are disabled. Mutating tools require explicit Approve/Deny in the UI; decisions and tool calls are appended to the server console log as `[agent]` audit lines.
- **Startup failure debugging**: if a server exits or errors before logging `Done`, the panel records a startup failure (`RuntimeState.startupFailure`), shows a prominent "Server failed to start" banner on every page of that server with the failure reason (exit code + last error line), and prefetches diagnostics (latest-start console output, latest crash report excerpt, runtime status). "Debug with AI" opens the agent with a prefilled prompt and the "Startup failure & logs" context automatically attached.
- **Lifecycle**: manage a user-level systemd unit `mc-panel.service` (create, edit unit text, enable/disable at boot, start/stop/restart, remove) and toggle per-server auto-start (servers start with the panel; orphaned server processes from a previous panel run are stopped on panel startup).
