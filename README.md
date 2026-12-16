English | [Русский](README.ru.md)

<p align="center">
  <img src="packages/app/public/favicon-v3.svg" width="72" height="72" alt="">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/app/public/kikicode-wordmark-dark.svg">
    <img src="packages/app/public/kikicode-wordmark-light.svg" alt="KikiCode" width="420" height="76">
  </picture>
</p>

<p align="center"><strong>A local fork of OpenCode that keeps the built-in free models working and stays out of OpenCode's way.</strong></p>

<p align="center">Based on OpenCode v2.3.0 · Desktop app, CLI, web UI and TUI</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Bun 1.4.4" src="https://img.shields.io/badge/bun-1.4.4-black.svg">
  <img alt="Base: OpenCode v2.3.0" src="https://img.shields.io/badge/base-OpenCode%20v2.3.0-4b5563.svg">
  <a href="https://github.com/kiki-koteyka/KikiCode/releases"><img alt="GitHub Releases" src="https://img.shields.io/badge/releases-GitHub-007ec6.svg"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#get-kikicode">Get KikiCode</a> ·
  <a href="#command-line">Command line</a> ·
  <a href="#data-isolation">Data isolation</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="#project-status">Status</a>
</p>

## Features

| Feature | What you get |
| --- | --- |
| **Free models** | Built-in opencode.ai free models keep working through a version switch (Settings → KikiCode → Free models, on by default). Turn it off and KikiCode sends its real CLI version, so the free models stop working with HTTP 426. No quota bypass or fallback routing. |
| **Kiki Prompt Engine** | `Auto JB` in the composer toggles the prompt switch and its chevron opens compact settings; in the TUI it is `/kikicode`, from the CLI `kikicode kiki on` / `off`. Every request carries a **Global profile** (always first) plus a **Model profile**: `Auto` matches a model-scoped profile by the current provider/model (longest match token wins) and falls back to the closest model-scoped profile by name when no token matches, `None` adds only the global one, or pick a profile manually. The same controls live in Settings → KikiCode → Prompt engine (`global` / `model`, resolved set and jailbreaks). User profiles are markdown files in `~/.config/kikicode/kiki/prompts/`. While enabled, project `AGENTS.md` discovery is suppressed. |
| **Jailbreaks from GitHub** | Optional runtime pull of community prompt profiles from `togg53192-cmd/jailbreaks` (Settings → KikiCode → Prompt engine → Jailbreaks, TUI `/kikicode` → `Jailbreaks`, or `kikicode kiki jailbreaks sync`). Prompts are not bundled: each becomes a model-scoped `jb-*` profile in `~/.config/kikicode/kiki/prompts/`, shown under its README model name with the repo folder as a label and auto-picked by clean model-match tokens; the modal has a search field, one chosen profile, a `Selected (N)` panel and one Apply that sets it as the model profile (or returns to Auto when none is selected). User profiles are untouched and synced files can be removed again. |
| **Appearance** | 30 themes: Default plus 14 dark and 15 light presets, plus background and accent color pickers. Changes preview live across the interface before saving; the saved theme is applied at startup. |
| **Agents & subagents** | Create, edit and delete custom agents as markdown files in `~/.config/kikicode/agents/<id>.md`, with mode, model, step limit, prompt and per-tool permissions. Built-in agents (Build, Plan, General, Explore) can be disabled. In the agent picker (TUI, web UI and desktop), the **Suggested** section pins your `Kiki` agent first and then lists agents whose names match the current model (family, version and variant, closest first, up to five); long lists get a scrollbar on the right. |
| **OpenCode sessions** | When `~/.local/share/opencode/opencode.db` exists, the server attaches it read-write as a second session source. OpenCode and KikiCode sessions appear in one list: the TUI session picker and the web/desktop recent sessions list group them source-first as `OpenCode` and `KikiCode`, sidebar rows mark KikiCode sessions, and opens and edits go to the database that owns the session while new sessions go to KikiCode's database. `~/.config/opencode` (providers, `AGENTS`, skills, MCP) is loaded underneath KikiCode's own config. No live OpenCode server is required; set `KIKICODE_SOURCES=0` to keep the databases separate. |
| **OpenCode import** | Read-only import from an existing OpenCode install: settings, provider keys and accounts, sessions with their messages and usage, agents, extensions, model/session state, and prompt history. Every category (including individual sessions, agents, credentials and files) can be picked with per-item checkboxes instead of copying a whole category. Existing KikiCode files are backed up first; imported rows are merged into KikiCode's own database. Run it again to sync new or changed sessions and keys. |
| **Data isolation** | Separate config, data, cache and state directories, CLI name, desktop app id, deep-link scheme and service ports. KikiCode's files stay separate; when OpenCode is present its config is read as a base layer and its database is attached for shared sessions. |
| **In-app updates** | Packaged desktop builds update from GitHub Releases with the existing **Check for updates** button and titlebar pill: a new release shows its changelog, downloads the Windows installer, verifies its SHA-256 via `SHA256SUMS`, installs over the running app and relaunches; **What's New** after restart shows the release notes. Official OpenCode updaters are never used; the standalone CLI and web UI stay manual. |

Deeper implementation notes, API endpoints and file formats are in [KIKICODE.md](KIKICODE.md).

## Get KikiCode

Download the latest build from [GitHub Releases](https://github.com/kiki-koteyka/KikiCode/releases).

| Target | How to get it |
| --- | --- |
| **Desktop app** | `kikicode-desktop-win-x64.exe` — one-click per-user installer (no admin rights; creates shortcuts; unsigned, so Windows SmartScreen may warn). Bundles the desktop UI and local CLI server. |
| **CLI and TUI** | `kikicode-cli-win-x64.zip` — standalone `kikicode.exe` (optional; the desktop app can also install it with **Install CLI**). |
| **Checksums** | `SHA256SUMS` — SHA-256 checksums for every release asset. |
| **Web UI** | Bundled with the CLI; start it with `kikicode serve` |
| **From source** | See [Build from source](#build-from-source) |

Packaged desktop builds update themselves from GitHub Releases: **Settings → Updates → Check for updates** (or the titlebar update pill) shows the release changelog, downloads `kikicode-desktop-win-x64.exe`, verifies `SHA256SUMS`, installs over the running app and relaunches; What's New after restart shows the same release notes. The standalone CLI and web UI are updated manually.

## Command line

| Command | What it does |
| --- | --- |
| `kikicode` | Open the TUI in the current directory |
| `kikicode serve --port 4096 --hostname 127.0.0.1` | Run the local server and web UI |
| `kikicode kiki status` | Show prompt, appearance and version-switch state |
| `kikicode kiki spoof status` | Show the detected upstream version and spoof switch (`on`, `off` to change) |
| `kikicode kiki ...` | Prompt profiles and appearance: `global`, `model`, `profiles`, `on`, `off`, `appearance` |

## Data isolation

| Item | Value |
| --- | --- |
| Config | `~/.config/kikicode` |
| Data | `~/.local/share/kikicode` |
| Cache | `~/.cache/kikicode` |
| State | `~/.local/state/kikicode` |
| Prompt profiles | `~/.config/kikicode/kiki/prompts/` |
| Custom agents | `~/.config/kikicode/agents/<id>.md` |
| Version switch | `~/.config/kikicode/kiki/upstream.json` |
| CLI command | `kikicode` |
| Desktop app id | `com.kikicode.desktop` (`com.kikicode.desktop.dev`, `com.kikicode.desktop.beta` for dev/beta) |
| Deep-link scheme | `kikicode://` |

KikiCode keeps its own config, data, cache and state directories, and managed service ports use a separate range; see [KIKICODE.md](KIKICODE.md) for port details. When an OpenCode installation is present, `~/.config/opencode` is loaded as a lower-priority config layer and `~/.local/share/opencode/opencode.db` is attached read-write as an additional session source, so OpenCode sessions open without copying and without a live OpenCode server. Set `KIKICODE_SOURCES=0` to keep the databases separate.

## Build from source

Tested on Windows with Bun 1.4.4. From the repository root:

```powershell
bun install --frozen-lockfile

$env:OPENCODE_CHANNEL = "dev"
$env:OPENCODE_VERSION = "0.1.0-kiki.1"

bun run packages/cli/script/build.ts --single --skip-install --outdir=dist

# Windows desktop resolves the built CLI through the baseline package directory
New-Item -ItemType Junction -Path packages\cli\dist\cli-windows-x64-baseline -Target packages\cli\dist\cli-windows-x64
Set-Location packages\desktop
bun run build
cmd /c rmdir ..\cli\dist\cli-windows-x64-baseline
```

- CLI output: `packages/cli/dist/cli-<target>/bin/opencode.exe` (or `opencode` on Unix). Without `--skip-web-ui` the local web UI is embedded.
- Desktop output: `packages/desktop/out`; `bun run pack` from `packages/desktop` packages the app unsigned into the repository-root `dist/desktop/`.

| Variable | Values | Purpose |
| --- | --- | --- |
| `OPENCODE_CHANNEL` | `dev` (default), `beta`, `latest` (stable; also accepted as `prod` by desktop scripts) | App identity, icons and bundled CLI channel. Build release CLI with `latest`, not `prod`: the CLI service channel name is `latest` (`service.json`, port 28910) |
| `OPENCODE_VERSION` | e.g. `0.1.0-kiki.1` | Stamped into the app and bundled CLI |
| `OPENCODE_TARGET` | `windows-x64`, `windows-arm64`, `linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64` | Build target; defaults to host |

To serve the web UI from the built CLI:

```powershell
packages\cli\dist\cli-<target>\bin\opencode.exe serve --port 4096 --hostname 127.0.0.1
```

The exact `cli-<target>` directory depends on the build host. If `OPENCODE_SERVER_PASSWORD` is set, open `http://127.0.0.1:4096/?auth_token=<base64(opencode:PASSWORD)>`.

## Project status

| Item | Status |
| --- | --- |
| Base | OpenCode v2.3.0 |
| Upstream | OpenCode 2.6.4 not merged yet |
| Updates | Desktop: GitHub Releases (changelog + verified installer); CLI and web UI: manual |

## Repository layout

| Path | Contents |
| --- | --- |
| `packages/app` | Web UI |
| `packages/cli` | CLI and standalone binary build |
| `packages/desktop` | Electron desktop shell and packaging |
| `packages/tui` | Terminal UI |
| `packages/gui-plugins` | Desktop GUI plugins (terminal, browser, SSH, WSL) |
| `packages/core`, `packages/server`, `packages/protocol`, `packages/sdk` | Runtime, server, API protocol and SDK |
| `packages/ai` | Provider and protocol implementations |

## License and attribution

KikiCode is MIT-licensed. The upstream copyright notice `Copyright (c) 2025 opencode` is preserved in [LICENSE](LICENSE) together with `Copyright (c) 2025-2026 KikiCode contributors`; [NOTICE](NOTICE) records the upstream attribution.

KikiCode is not affiliated with or endorsed by the OpenCode team or Anomaly Innovations.

Detailed implementation notes: [KIKICODE.md](KIKICODE.md).

<p align="center">
  <a href="https://github.com/kiki-koteyka/KikiCode">Repository</a> ·
  <a href="https://github.com/kiki-koteyka/KikiCode/issues">Issues</a> ·
  <a href="KIKICODE.md">KIKICODE.md</a>
</p>
