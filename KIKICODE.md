# KikiCode

KikiCode is a local, opinionated fork of [OpenCode](https://github.com/anomalyco/opencode) (base: v2.5.1)
with its own brand, its own config/data roots and the **Kiki Prompt Engine** (the Auto JB switch), appearance
presets, agent editor and an OpenCode **version spoof** that keeps built-in free models working. It is not
affiliated with or endorsed by the OpenCode team.

## What is different from upstream OpenCode

- **Own identity**: config, cache, state and data live under `kikicode` (`~/.config/kikicode`,
  `~/.local/share/kikicode`, `~/.cache/kikicode`, `~/.local/state/kikicode`). When an OpenCode install is
  present, its config is loaded as a lower-priority base layer and its session database is attached
  read-write (see "OpenCode session sources"). CLI name is `kikicode`; desktop app id is `com.kikicode.desktop` (product name KikiCode);
  desktop "Install CLI" (macOS) installs to `~/.kikicode/bin/kikicode`; exported logs read only `kikicode` log dirs.
- **Isolated service + updater**: managed service ports are KikiCode's own block (`0xc0ee`/`0xc0ef`,
  Windows `0x70ee`/`0x70ef`; custom channels use 5 000–8 999, outside the upstream range) and upstream OpenCode
  updates are never used — KikiCode never checks opencode.ai releases or installs an official OpenCode binary.
  Packaged desktop builds update themselves from `https://github.com/kiki-koteyka/KikiCode/releases` through
  the existing Settings → Updates button and update pill: a newer release shows its changelog, downloads
  `kikicode-desktop-win-x64.exe`, verifies `SHA256SUMS`, and installs the NSIS update; after restart the What's
  New dialog shows the release notes. Development runs stay off unless `KIKICODE_UPDATE=1`; `KIKICODE_UPDATE_API`
  overrides the GitHub API base for local tests. The standalone CLI updater remains gated (`KIKICODE_UPDATE=1`),
  and the browser web UI never offers an update.
- **KIKICODE wordmark**: eight letter glyphs drawn in the original OpenCode geometric pixel typeface
  (24×30 letter cells, 4×5 block cells of 6 px, 30-unit pitch, weak counter shadows) — the new-session
  wordmark, the About wordmark, the small mark/splash icon and the TUI banner all read KIKICODE. The final
  `E` reuses the OpenCode `e` cell pattern so the new-session lodger hole (222, 15) stays aligned.
- **KikiCode app icon — B2 "Grid"**: pixel `K` from the wordmark on a 4×5 grid of 64 px cells (canvas 512,
  margins 128/96, outer box 256×320) on the OpenCode `#131010` background, with the full-height stem
  (`y=96…416`) and two symmetric `#5A5858` weak blocks at `(192,160)` and `(192,288)`. `kikicode-logo.svg`
  uses only `#131010`, `#FFFFFF`, `#5A5858`; `kikicode-mark.svg` is the transparent `currentColor` mark for
  inline UI. The icon is applied to every `packages/desktop/icons/{dev,beta,prod}` asset (PNG sizes, Windows
  `icon.ico`, macOS `icon.icns` / `icon.icon`, Windows Store tiles, Android mipmaps, iOS AppIcons), to the
  web/PWA favicons in `packages/app/public` and `packages/ui/src/assets/favicon`, to `packages/app/manifest.json`
  (`name`/`short_name` KikiCode, icons generated per channel by `packages/app/vite.icons.ts`), to the social
  share cards and to the About marks. Notification icon uses the local `/favicon-96x96-v3.png`. The icon
  sources and generated assets are checked in under `packages/desktop/icons` and `packages/app/public`.
- **Prompt switch (Auto JB)** — every model request (`context`, `compaction`, `generate`) carries a
  configurable instruction set in `<kiki-prompt …>…</kiki-prompt>`; project `AGENTS.md` discovery is
  suppressed while the switch is on.
- **OpenCode version spoof (free models)** — opencode.ai gates free models on the upstream client version in
  `User-Agent` and answers old versions with HTTP 426 `UpgradeRequired` ("Update OpenCode to the latest version
  to use free models."). KikiCode keeps its own `0.1.0-kiki.N` CLI/API version, but outbound `App.useragent()`
  headers present `opencode/latest/<latest-upstream>/<client>` while the spoof switch is on. **Without this
  switch free models will not work** (HTTP 426). The latest upstream version is fetched from
  `https://registry.npmjs.org/@opencode/cli/latest` at server start and refreshed every 6 hours (fallback
  `2.5.1`); `KIKICODE_SPOOF_VERSION` overrides the version string and `KIKICODE_SPOOF=0/1` overrides the
  switch. Kiki Route (Cloudflare identity/egress rotation, curl-impersonate TLS spoofing, fallback provider
  rerouting and cooldown/counters) was removed: free models are only used within their normal quota.

## Prompt engine

State: `~/.config/kikicode/kiki/prompt.json`

```json
{ "enabled": true, "global": "kiki-spec", "model": "auto" }
```

- Built-in profile: `kiki-spec` (**Kiki Spec** — the Kiki Operating Specification).
- User profiles: markdown files in `~/.config/kikicode/kiki/prompts/*.md`, re-read on every request:

  ```md
  ---
  id: deepseek-tuned
  name: DeepSeek tuned
  description: Extra set for DeepSeek models
  scope: model
  match: deepseek, glm
  ---
  Your instruction text...
  ```

- Two layers, never an arbitrary stack:
  1. **Global profile** (`global`) always goes first. It defaults to `kiki-spec`; any built-in or user profile
     can be chosen, and a missing/invalid id falls back to Kiki Spec.
  2. **Model profile** (`model`) is appended after the global profile. `auto` picks the model-scoped profile
     whose `match` token appears in `<providerID>/<modelID>` (case-insensitive, longest matching token wins);
     if no token matches, it falls back to the closest model-scoped profile by name/token similarity (typos,
     renamed aliases; anchored on a distinctive shared/fuzzy word, never an unrelated profile) and reports
     `modelMatch: "nearest"`, otherwise only the global profile is used.
     `none` adds nothing; or a specific profile id can be chosen manually. If the chosen model profile is the
     same id as the global profile it is included once.
- Legacy `prompt.json` with a non-auto `profile` maps that id to `global` and defaults `model` to `auto`; old
  `extra` stacks and custom `content` are not carried over.
- **Jailbreaks from GitHub** (`Settings → KikiCode → Prompt engine → Jailbreaks`, TUI `/kikicode` →
  `Jailbreaks`, `kikicode kiki jailbreaks [sync|clear|status]`, `GET/POST /_kiki/jailbreaks`,
  `POST /_kiki/jailbreaks/clear`): optional runtime pull of community prompt profiles from
  `https://github.com/togg53192-cmd/jailbreaks` (the prompts have no license, so they are never vendored —
  only downloaded on demand). The repository tarball is parsed in memory (no scripts/configs executed), and
  each prompt becomes a model-scoped `jb-*` markdown profile in `~/.config/kikicode/kiki/prompts/`. Its
  display name is the model alias from the repo README (or the filename when no alias exists; duplicate
  aliases are split by filename variant or folder), and its `match` tokens are clean slugs of that alias —
  dotted/dashed versions, compact form and the model-family fallback (no folder names or n-gram permutations).
  The modal lists each profile as the model name over its repo folder; match tokens stay out of the list and
  are only used by `auto`. Sync is idempotent; only files tracked in
  `~/.config/kikicode/kiki/jailbreaks.json` are overwritten/removed, so user profiles stay untouched. `auto`
  picks the matching profile with the longest match token (or the closest model-scoped profile by name when no token matches). Up to 256 user profiles are supported. In
  Settings → KikiCode the Jailbreaks modal lists synced profiles under a settings-style search: radio rows
  choose one profile, the `Selected (N)` bar shows the choice, and `Apply` sets it as the model profile (or
  returns the model profile to `auto` when nothing is selected).

## Updates (GitHub Releases)

Packaged desktop builds use KikiCode's own updater instead of OpenCode's. The existing updates UI stays:
**Settings → Updates → Check for updates**, the titlebar update pill, and the app menu's Check for Updates.

- **Release feed**: `https://api.github.com/repos/kiki-koteyka/KikiCode/releases?per_page=100` (override the API
  base with `KIKICODE_UPDATE_API`; `KIKICODE_UPDATE=1` enables the updater in unpackaged dev runs). The updater
  reads the published release list rather than `/releases/latest`, because `/releases/latest` skips prereleases
  and KikiCode versions (`0.1.0-kiki.N`) are semver prereleases; drafts are ignored and the newest version is
  chosen by semver. Versions are compared as semver with KikiCode's `-kiki.N` prerelease labels.
- **Changelog**: the release `body` is shown as plain text in the update dialog before installing and in the
  post-update **What's New** dialog (which reads the GitHub releases list between the previously seen and the
  current version; the `releaseNotes` setting still controls it).
- **Download & install**: for Windows the updater picks `kikicode-desktop-win-x64.exe`, downloads it to
  `<userData>/updates/<version>/`, requires the release's `SHA256SUMS` asset and verifies the SHA-256 before the
  installer is accepted. Install spawns the NSIS installer with `--updated /S /NCRC --force-run` and quits the app
  so the installer replaces the per-user app and relaunches it. Releases without a matching desktop installer
  (other platforms or asset-less releases) fall back to opening the GitHub Release page.
- **Errors**: a missing release, HTTP failure, malformed payload, missing checksum, hash mismatch, or timed-out
  download surfaces as the updater error state/toast; the app keeps running the current version.

## Version spoof (free models)

Config: `~/.config/kikicode/kiki/upstream.json` (`{ "spoof": true }`; missing file means on). The switch
lives in **Settings → KikiCode → Free models → Spoof OpenCode version**, in the TUI `/kikicode` dialog and in
`kikicode kiki spoof [on|off|status]`. Turning it off sends the real KikiCode `User-Agent` again — **free
models will stop working** because opencode.ai answers HTTP 426 `UpgradeRequired` for old versions.

- `App.useragent()` returns `opencode/latest/<version>/<name>` while the spoof is on for KikiCode builds
  (`-kiki.` version) or when `KIKICODE_SPOOF_VERSION` is set; otherwise it returns the real
  `opencode/<channel>/<version>/<name>`.
- Upstream version detection (`packages/util/src/kiki-upstream.ts`): at server startup (and every 6 hours)
  `ensureUpstreamVersionRefresh()` fetches `https://registry.npmjs.org/@opencode/cli/latest` (5 s timeout),
  validates semver and caches the version in memory; fallback is `2.5.1` until the first successful lookup.
  `KIKICODE_SPOOF_VERSION` overrides the version string without a rebuild; `KIKICODE_SPOOF=0/1` overrides
  the on/off switch (env beats the config file). `GET /_kiki/upstream` returns `{ spoof, version, fallback,
  source, path }`; `POST /_kiki/upstream` accepts `{ spoof: boolean }` and writes the config file atomically.
- The previous Kiki Route layer (Cloudflare identity rotation, WARP/Tor egress, curl-impersonate TLS
  spoofing, fallback provider rerouting, cooldown/counters and its CLI/HTTP/UI/TUI controls) has been
  removed. KikiCode uses the shared free pool honestly within its quota.

## Appearance (custom colors)

Config: `~/.config/kikicode/kiki/appearance.json` (`{ "background": "#rrggbb", "accent": "#rrggbb" }`, both optional).

- **Background**: the chosen color seeds a complete semantic palette emitted as a late unlayered `:root`
  override (`kiki-appearance-overrides`, last in `<head>`, no theme files edited). Scheme selection is
  contrast-based (black vs white text, threshold at relative luminance 0.179), so mid-tone colors pick the
  readable scheme. Surfaces mix the background toward white (dark scheme) or black (light scheme) —
  `bg-base` = chosen color, `bg-deep` ≈ 35% darker (dark scheme) / 3% darker (light), `layer-01…04` stepped
  lighter (dark) or darker (light); text/icon hierarchy fades the foreground toward the background; borders,
  overlays, states and agent tokens follow the scheme; legacy v1 aliases (`background-base`, `text-base`,
  `text-strong`, `surface-*`, `syntax-*`, etc.) are emitted too so navigation/session surfaces stay
  coherent when a custom background forces a different scheme than the active OpenCode theme. Clearing the
  background removes every forced artifact (`data-kiki-appearance`, inline background, forced scheme,
  theme-color) even when an accent remains.
- **Accent**: drives the blue ramp (`--v2-blue-600` = chosen accent), accent-bearing semantics
  (`background-bg-accent`, `text-accent`/hover, `code-accent`/`code-path`, `icon-accent`/hover,
  `border-focus`, info states, agent build) with contrast-safe text/focus shades, and accent-tinted
  hover/pressed overlays. When set, component rules also tint `neutral` / `contrast` / `submit` buttons and
  icon buttons with the accent plus a readable on-accent foreground, `::selection`, and native
  `accent-color`; default (no custom colors) leaves OpenCode's neutral look untouched.
- **Preload cache**: the active CSS/scheme/page color are cached in `localStorage` (`kiki.appearance.*`) and
  `public/oc-theme-preload.js` applies them before first paint, avoiding a default-theme flash on reload.
- **No PWA service worker**: KikiCode serves its web UI from the local server, so it never registers a
  service worker (the upstream Workbox generation plugin is removed from `vite.config.ts`). New pages
  unregister any leftover registration and delete `workbox-*` caches; `public/sw.js` is a tiny self-destruct
  worker that activates immediately, clears the old precache and unregisters itself when an existing browser
  profile still has the old Workbox worker. This prevents stale `index.html`/JS bundles after rebuilding
  KikiCode. The `vite.pwa.ts` helper remains only for the upstream e2e fixture tests.
- **Theme presets** (Color preset dropdown, 30 themes): `default` plus 14 dark and 15 light palettes —
  `mint`, `amber`, `forest`, `crimson`, `graphite`, `ink`, `coffee`, `slate`, `olive`, `turquoise`, `abyss`,
  `ruby`, `velvet`, `charcoal`, `paper`, `porcelain`, `mist`, `seafoam`, `turquoise-light`, `lemon`, `stone`,
  `cucumber`, `blossom`, `lilac`, `apricot`, `ice`, `arctic`, `coral`, `amberlight`. Each preset is a stored
  background+accent pair; the palette generator expands it into the full theme. Each dropdown option shows
  the theme name on the left and a small two-tone colour square (background | accent) on the right (Custom
  uses the current custom colours). To add a theme, add one `{ id, name, description, background, accent }`
  entry to `Presets` in `packages/util/src/kiki-appearance-colors.ts` — it shows up in the Color preset
  dropdown, `/api/_kiki/appearance` presets and `kikicode kiki appearance --preset <id>` automatically.
  Any custom background/accent hex can still be picked from the color pickers.
- CLI: `kikicode kiki appearance [--preset <id>] [--background #hex|none] [--accent #hex|none] [--reset]`.
- Settings → KikiCode has the Appearance section: preset picker, background & accent color pickers, restore.

## Transfer data from OpenCode

Settings → KikiCode has a **Transfer data** section: the "Transfer data from OpenCode" row opens a full modal
dialog (OpenCode `Dialog` overlay centered above the app, with header/close, scrollable body and footer) with
one switch per data category, expandable **Choose specific items** pickers under every category, source paths,
selected item count and Transfer / Cancel actions. Categories can be transferred whole or as selected items:
individual sessions (with their messages, parts, project/worktree and blobs), individual credentials/accounts,
specific agent/skill/config/model/prompt files. The picker shows a search box and All/None controls for long
lists (sessions, credentials). OpenCode's directories and database are only read — KikiCode's isolated roots
(`~/.config/kikicode`, `~/.local/state/kikicode`, `~/.local/share/kikicode`) are the only targets. Existing
KikiCode files and the KikiCode database are backed up first under
`~/.config/kikicode/migrate-backup/<timestamp>/`.

| Category | Source (from `roots("opencode")`) | Target (`roots("kikicode")`) |
| --- | --- | --- |
| `settings` | config `opencode.json`, `opencode.jsonc`, `cli.json`, `tui.json` (never `service.json`) | config, same names |
| `credentials` | data `opencode.db` tables `account`, `control_account`, `account_state`, `credential` | data `opencode.db`, upserted rows |
| `sessions` | data `opencode.db` tables `project`, `project_directory`, `workspace`, `worktree`, `permission`, `blob`, `instruction_blob`, `session_v2`, `session_message`, `session_part`, `blob_ref`, `instruction_entry`, `instruction_state` | data `opencode.db`, upserted rows |
| `agents` | config `AGENTS.md` + `AGENTS/` (or `agents/`) markdown subagents | config `AGENTS.md`, `agents/` |
| `extensions` | config `command(s)`, `skill(s)`, `plugin(s)`, `theme(s)`, `mode(s)`, `tool(s)` dirs if present | config, same folder names |
| `models` | state `model.json`, `session.json`, `latest/tui/**` | state, same paths |
| `prompts` | state `prompt-history.jsonl` | state `prompt-history.jsonl` |

The Agent/skills/commands etc. transferred from OpenCode's newer `AGENTS/` layout land in KikiCode's native
agent store (`~/.config/kikicode/agents/<id>.md`). Some settings take effect after restarting KikiCode.

Database categories open OpenCode's `opencode.db` read-only (WAL-safe) and upsert only the columns shared
with KikiCode's schema by primary key, so OpenCode keeps running untouched and KikiCode-only sessions/projects
are preserved. `session_inbox` (unconsumed work), `job`, `event`, and OpenCode-only tables are skipped.
Running the transfer again merges new/changed sessions and credentials (snapshot sync); it does not write back
to OpenCode. The KikiCode DB backup is created with `VACUUM INTO` at `<backup>/data/opencode.db`.
`GET /_kiki/migrate` returns the read-only plan (source/target paths, per-category availability, raw row/file
count, byte size and an `items` array with ids/labels/details/bytes); `POST /_kiki/migrate` accepts
`{ categories: [...], items?: { sessions: ["ses_..."], settings: ["config:opencode.json"], ... } }` and performs
the copy, returning per-category copied/overwritten counts, bytes, optional backup path and a fresh plan. When
`items` is omitted for a category the whole category is copied (backward compatible); a selected session copies
only that session's messages, parts, blobs, instructions and referenced projects/worktrees/workspaces.

## OpenCode session sources

When the server opens KikiCode's own database (`<data>/kikicode/opencode.db`) and
`<data>/opencode/opencode.db` exists, it attaches the OpenCode database read-write as `oc` and installs
TEMP VIEWs + INSTEAD OF triggers over the 19 shared tables (`session_v2`, `session_message`, `session_part`,
`session_inbox`, `instruction_state`, `instruction_entry`, `instruction_blob`, `permission`, `project`,
`project_directory`, `workspace`, `worktree`, `blob`, `blob_ref`, `job`, `credential`, `account`,
`account_state`, `control_account`). The code lives in `packages/core/src/database/kiki-sources.ts` and is
installed after migrations in `database.ts`; `KIKICODE_SOURCES=0` disables it and any attach/install error
only turns the merge off.

- **Reads**: the view returns main rows first and `oc` rows whose primary key is not in main, so sessions,
  messages, parts, projects and credentials from both databases share one list without copying anything.
  OpenCode-only tables (`artifact`, `automation`, `blob_v2`, `codemode_*`, `env_secret`, `machine`, `space`)
  and `schedule` stay in their own database; `kv`, `migration`, `event` and `event_sequence` are main-only.
- **Writes**: triggers route by ownership. Session-scoped tables (`session_message`, `session_part`,
  `session_inbox`, `instruction_*`, `blob_ref`, `job`) go to `oc` when `session_id` lives there, otherwise to
  main. `session_v2` inserts go to main, `UPDATE`/`DELETE` apply to whichever database holds the key.
  `project` upserts write main and mirror into `oc` when the project already exists there. `worktree`,
  `project_directory`, `permission`, `workspace`, `credential` and account tables route existing keys to
  `oc` and new keys to main. `blob` and `instruction_blob` are inserted into both databases; delete applies
  to both. `worktree` distinguishes claim (`WHERE ... strategy IS NULL`, keeps another strategy) from
  replace (no `WHERE`, overwrites).
- **UPSERT on views**: SQLite rejects `ON CONFLICT` on views, so `EffectSQLiteSession.execute` rewrites
  such statements through `rewriteQuery`: the target becomes `__kiki_ignore_<table>` (DO NOTHING) or
  `__kiki_upsert_<table>` (DO UPDATE) and parameters that belonged to the removed conflict clause are
  dropped. The sibling view's trigger performs the conflict action against the real table.
- **Recovery safety**: `SessionStore.listSuspended` and `releaseOrphanedChildClaims` only consider rows in
  `main.session_v2`, so KikiCode startup never adopts or releases in-flight claims of OpenCode sessions.
- **Shared config**: `ConfigDiscovery` adds `<config>/opencode` (when the config dir is named `kikicode`)
  as a `shared` global source below `~/.config/kikicode`. Providers, `AGENTS` markdown agents, skills and
  MCP entries from `~/.config/opencode` are therefore available to standalone KikiCode; KikiCode's own
  config and agents override them.
- **Source labels**: `Session.Info.source` (`"kikicode"` or `"opencode"`) is computed by `SessionStore.get`/`list`
  from `main.session_v2` (`packages/core/src/session/info.ts`, `sessionSelect`) and flows through the HTTP API.
  `GET /_kiki/sessions/sources` also returns `{ ok: true, kikicode: [sessionID...] }` from `main.session_v2`.
  The TUI session list and the app home recent-sessions list group source-first (`OpenCode · Today`,
  `KikiCode · Today`), and organized sidebar rows label KikiCode sessions.

## CLI

```
kikicode kiki status                      # prompt + spoof summary
kikicode kiki appearance [--preset id] [--background #hex|none] [--accent #hex|none] [--reset]
kikicode kiki spoof [on|off|status]       # OpenCode version spoof for free models
kikicode kiki on | off                    # prompt switch
kikicode kiki profiles                    # list built-in + user profiles
kikicode kiki global <profile-id>          # select global profile
kikicode kiki model <auto|none|id>         # select model profile
```

## HTTP side-channel

Authenticated with the server's normal credentials (Basic auth / session cookie):

| Method | Path | Body / Notes |
| --- | --- | --- |
| GET | `/_kiki/prompt?provider=&model=` | prompt state, profiles, resolved text |
| POST | `/_kiki/prompt` | `{ enabled }`, `{ global }`, `{ model }` (`auto`, `none`, or a profile id) |
| GET | `/_kiki/upstream` | version spoof state `{ spoof, version, fallback, source, path }` |
| POST | `/_kiki/upstream` | `{ spoof: boolean }` — enable/disable the OpenCode version spoof (off breaks free models) |
| GET | `/_kiki/agents` | agent list (built-in + custom) and agents directory |
| POST | `/_kiki/agents` | save a custom agent (id, description, mode, model, steps, prompt, permissions) |
| POST | `/_kiki/agents/remove` | `{ id }` — delete a custom agent (built-ins cannot be deleted) |
| POST | `/_kiki/agents/builtin` | `{ id, enabled }` — disable/re-enable a built-in agent via override file |
| GET | `/_kiki/appearance` | appearance state, presets, config path |
| POST | `/_kiki/appearance` | `{ preset }` \| `{ background, accent }` \| `{ reset: true }` (hex colors, or null to clear) |
| GET | `/_kiki/sessions/sources` | `{ ok: true, kikicode: [sessionID...] }` — session ids stored in KikiCode's own database (everything else came from the attached OpenCode database) |
| GET | `/_kiki/migrate` | read-only OpenCode migration plan (source/target paths, categories, counts, bytes) |
| POST | `/_kiki/migrate` | `{ categories: ["settings" \| "agents" \| "extensions" \| "models" \| "prompts"] }` — copy selected data with backup |

## UI surfaces

- **Settings → KikiCode** tab — the topmost item in the Settings navigation, marked with the KikiCode K
  mark image (`settings/kikicode/kikicode-icon.png`) instead of a generic glyph. Every KikiCode-only
  setting lives here, built from the same settings primitives and styling as the rest of OpenCode's
  settings: **Appearance** (color preset, background color, accent color, restore) and **Prompt engine
  (Auto JB)** — one section with the core prompt rows (inject switch, **Global profile**, **Model profile**
  (`auto` / `none` / profile id) and resolved set) plus **Jailbreaks from GitHub** (separate modal dialog with
  a settings-style search over synced `jb-*` profiles; rows show the README model name over its repo folder,
  one radio choice, a `Selected (N)` bar and one Apply that sets the model profile or returns it to `auto`
  when nothing is selected; pull/remove controls live in the same dialog). Then **Free
  models** (Spoof OpenCode version switch — the description warns that free models will not work when it is
  off), **Agents & subagents**, and **Transfer data** (OpenCode migration modal with per-category switches and
  expandable per-item pickers for sessions, credentials, agents and files).
  - **Appearance color picker**: the Background and Accent rows use an inline-Select-style trigger (live
    swatch, current hex or "Theme default", chevron, Clear). Clicking opens a floating HSV picker with a
    "Current" reference chip (saved color, or the active theme's computed color when inherited), a large
    live preview card (`Aa`, hex, sample lines and the opposite active color as a pill), saturation/
    brightness pad, hue slider, hex input (validated, 3/6 digit) and a 12-swatch preset grid. Draft colors
    preview live across the whole app; Apply or clicking outside saves, Cancel / Escape / clicking other
    appearance controls reverts, and keyboard arrows work on the pad and hue slider.
  - **Agents & subagents**: custom agents are created/edited/deleted from the UI and stored as native
    OpenCode agent markdown files in `~/.config/kikicode/agents/<id>.md` (frontmatter: description, mode
    `subagent|primary|all`, optional `provider/model`, steps, permissions; body = system prompt). The
    editor exposes id, description, mode, model, max steps, prompt and per-action tool permissions
    (`*`, read, edit, write, shell, webfetch, websearch, subagent, external_directory → default/allow/ask/deny).
    Built-in agents (Build, Plan, General, Explore) have an enable switch that writes/removes a minimal
    `disabled: true` override file; the config watcher reloads agents automatically.
- **Composer**: the `Auto JB` split control next to the agent/model pickers shares one reactive state with
  Settings → KikiCode. Its chevron button opens a compact card centered above the control: Auto JB switch,
  **Global profile**, **Model profile** (`Auto (by model)`, `None`, or a manual id) with a line explaining
  what was matched for the current provider/model, the resolved summary/character count, and «All settings».
  Failures surface as a toast; `Esc` and outside clicks close the card.
- **Agent pickers**: the TUI dialog (`DialogAgent`, `dialog-agent.tsx`) and the web/desktop composer
  (`ComposerEditorSelect` in `packages/app/src/composer/editor/editor.tsx`) group options into `Suggested`
  and `All agents`, show a scrollbar on the right when the list is long (`ScrollBox` scrollbar for the TUI,
  `.composer-select-menu` CSS for the app), and order `Suggested` with the `Kiki` agent first and then model
  matches computed by `packages/util/src/kiki-agent-suggest.ts` (`glm-5.3-flash` → `glm-5.3-flash-gh`,
  `glm-5.3-gh`, `glm-5.4-gh`, up to five; match tokens: model family, version, variant, compact prefix, plus
  an agent's explicit `model` field). The TUI session list and the app home recent-sessions list group by
  source first (`OpenCode · Today`, `KikiCode · Today`, pinned per source in the TUI).
- **Side-channel server**: `/_kiki/prompt` validates every field (`enabled` boolean, existing profile ids for
  `global`/`model`, plus `auto`/`none` for `model`) before writing anything; `/_kiki/upstream` validates
  `{ spoof: boolean }` and writes the toggle to `<config>/kiki/upstream.json`.

## Build

Requires Bun 1.4.4+ (the upstream build script checks `packageManager`).

```powershell
$env:OPENCODE_CHANNEL = "dev"; $env:OPENCODE_VERSION = "0.1.0-kiki.1"
bun run packages/cli/script/build.ts --single --skip-install --outdir=dist
# binary: packages/cli/dist/cli-windows-x64/bin/opencode.exe
```

Without `--skip-web-ui` the CLI build also builds `packages/app` and embeds the web UI archive, so
`kikicode serve --port 4096` serves the KikiCode web app. Open `http://127.0.0.1:4096/?auth_token=<base64(opencode:PASSWORD)>`
when a password is set (`OPENCODE_SERVER_PASSWORD`).

Release builds use `OPENCODE_CHANNEL=latest` for both the CLI and the desktop app (the desktop scripts map
`latest` to the `prod` identity: product name KikiCode, app id `com.kikicode.desktop`, prod icons). Do not pass
`prod` to the CLI build: the CLI service channel is `latest`, so an unknown `prod` channel falls into the custom
channel hash port block (5000–8999) and writes `service-prod.json`, leaving the desktop waiting for `service.json`
on port 28910. `OPENCODE_VERSION` (e.g. `0.1.0-kiki.35`) stamps the app, bundled CLI and installer version.

## Tests

```powershell
cd packages/util
bun test test/
```

The wordmark geometry is generated from the 4×5 cell bitmaps with the maintainer's
`gen-kiki-wordmark.mjs` helper (not required at runtime). `--verify` checks that `logo.tsx`,
`typography/wordmark/wordmark.tsx`, `new-session/wordmark.tsx` and `animated-wordmark.tsx` all still match
the generated geometry and viewBoxes.
