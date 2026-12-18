# KikiCode agent instructions

This checkout is **KikiCode** — a local, opinionated fork of OpenCode v2.5.1 (MIT) with its own brand,
config/data roots, Prompt Engine (Auto JB), appearance system, agent editor, OpenCode session sharing and
GitHub Releases updater. It is not affiliated with or endorsed by the OpenCode team.

Read this whole file before changing anything. It is the project-level instruction source for every agent
working on KikiCode. Package-level `AGENTS.md` files add local rules for upstream OpenCode code; where they
conflict with this document, **this document wins**. `KIKICODE.md` is the architecture reference, and
`README.md` / `README.ru.md` are the user-facing docs.

## 0. Workspace, operator and hygiene rules

- **Paths.** The repository is `C:\KikiCode\kikicode`; the operator workspace is `C:\KikiCode`. The worklog is
  `C:\KikiCode\WORKLOG.md`; release notes/research live in `C:\KikiCode\research\`; staged release assets live
  in `C:\KikiCode\dist\release-<version>\`. Never commit `WORKLOG.md`, release staging, research notes or
  personal paths — they live outside the repository.
- **Worklog is the last action.** Every agent reply to the operator must be preceded by appending an entry to
  `C:\KikiCode\WORKLOG.md` as the **last tool call** before the reply. Append only; never rewrite history.
  Record what changed, commands/tests actually run and their results, artifact paths/sizes/SHA-256, decisions,
  blockers and next step. Do not mention the worklog write as an afterthought in the reply — do it first.
- **Subagent replies.** Read-only audit subagents report to the orchestrator and do not write `WORKLOG.md` or
  repository files; the orchestrator records their results in `WORKLOG.md`.
- **Chat vs. repository.** Talk to the operator in Russian, direct and concise. The operator's workspace
  "pohuy" mode permits Russian mat **in chat replies only**. Code, comments, commit messages, docs, release
  notes, PR descriptions and UI copy stay clean and professional: no mat, no emoji unless requested, no
  meta-commentary or references to internal policies. Never put operator chat slang into repository files.
- **Instruction files.** Before changing any `AGENTS.md`, `CLAUDE.md`, system-prompt or instruction/config file,
  state plainly which exact file(s) and what will be written. Do not silently edit agent instructions.
- **Subagents.** In this workspace use only the operator-approved subagents (`beam-uncensored`,
  `deepseek-uncensored`) unless the operator explicitly asks for another. Give audit subagents read-only
  scopes; only let them edit when specifically assigned non-overlapping work. Subagents never push, publish,
  install, kill services or touch the operator's real data.
- **Official OpenCode is untouchable.** Never stop, kill, restart or reconfigure the official OpenCode
  process/service listening on `127.0.0.1:28894`, and never write to `~/.local/share/opencode`,
  `~/.config/opencode`, `~/.local/state/opencode` or `~/.cache/opencode`. They are read-only inputs for
  migration and shared-session features. KikiCode's own service is separate: `127.0.0.1:28910` (Windows
  `0x70ee`; fallback block `28911` / `0x70ef`), state in `~/.local/state/kikicode/service.json`. Only stop
  KikiCode's own app/service, and only when an explicit rebuild/relaunch needs it (`kikicode service stop`,
  quit the KikiCode desktop window, or kill a KikiCode process you started). Verify identity/port before any
  kill; never kill by image name alone.
- **Real user data is read-only.** Never mutate or delete the operator's real data under
  `~/.config/kikicode`, `~/.local/share/kikicode`, `~/.cache/kikicode` or `~/.local/state/kikicode` during
  tests. Use a temporary XDG sandbox (`XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`,
  `XDG_STATE_HOME` pointing to a temp directory) or an isolated tmp HOME. Never print, copy or commit
  credentials/passwords from `service.json`, provider configs or logs; redact tokens in reports.
- **Disk budget.** Keep `C:\KikiCode` at or below **3 GB** (hard maximum 5 GB). After every build, clean
  generated `packages/app/dist`, `packages/cli/.cache`, `.map` files, the `cli-windows-x64-baseline` junction
  and intermediate `packages/desktop/dist` files after copying needed release assets. Do **not** delete
  `node_modules/.bun/lighthouse@13.4.1+...` (electron-builder needs the production `lighthouse` dependency) or
  the local dev build needed by the operator's shortcut unless you are rebuilding it. Measure the workspace
  size when finishing any build/packaging task.
- **Bun.** Requires Bun 1.4.4+. Bun may not be on `PATH`; use the workspace's local Bun 1.4.4 tool cache
  (`bun.exe` in its `bun-windows-x64` directory) by prepending that directory to `PATH` for scripts that
  spawn `bun` or `bun x`.
- **Answer questions first.** When the operator asks how something works or whether a thing is feasible,
  answer directly before starting a build/refactor. Changes apply to TUI + web UI + desktop unless the
  operator narrows the scope; desktop is launched through the `KikiCode Desktop` Start Menu shortcut so the
  taskbar shows `KikiCode Desktop`.
- **No publishing without explicit command.** Never run `git push`, create a GitHub repository, tag, release,
  upload release assets, publish a package, add remotes/secrets or configure signing unless the operator
  explicitly commands it. As of the current pre-release state the public repo `kiki-koteyka/KikiCode` does
  not exist yet (`gh` is logged in as `kiki-koteyka`).
- **Single-commit fork state.** Until the first public release, `main` holds a single amended commit:
  `chore: prepare KikiCode fork for public release`. After edits, stage everything and
  `git commit --amend --no-edit`; keep the working tree clean and do not create branches/worktrees unless
  asked. Ignore upstream instructions about `dev`, `origin/dev`, PR targets and Changesets while in this
  state. Once the public repo is live and normal contribution starts, follow the operator's new instruction.
- **Self-update of these rules.** If build/release/architecture facts here become stale, update this file as
  part of the change that made them stale (after stating the edit to the operator as required above).

## 1. Release assets and release checklist

Current release line: `0.1.0-kiki.N` (bump `OPENCODE_VERSION` for every release; never reuse a version for a
different build). Release notes drafts live in `C:\KikiCode\research\release-notes\v<version>.md`.

Staged release directory `C:\KikiCode\dist\release-<version>\` contains exactly:

| File | Contents |
| --- | --- |
| `kikicode-desktop-win-x64.exe` | NSIS one-click, per-user Windows x64 installer built by electron-builder (`artifactName: kikicode-desktop-${os}-${arch}.${ext}`) |
| `kikicode-cli-win-x64.zip` | `kikicode.exe` (renamed from the built `opencode.exe`) + `LICENSE` + `NOTICE` |
| `SHA256SUMS` | GNU format `<lowercase-sha256>  <filename>` for every release file above (not itself) |

- Installer is **unsigned** for now: SmartScreen warns on first run, and the updater's `SHA256SUMS` check is
  integrity (same-origin), not an Authenticode signature. Do not claim it is signed; signing needs operator
  credentials and is out of scope unless requested.
- Do not ship `win-unpacked/`, `.blockmap`, `latest.yml` or debug artifacts in GitHub Releases unless the
  operator explicitly asks. The updater only consumes the installer asset and `SHA256SUMS`.
- Release checklist for a new version:
  1. Make code/doc changes, run checks and tests (section 5), amend the single commit.
  2. Build CLI with `OPENCODE_CHANNEL=latest` and the new `OPENCODE_VERSION` (section 2).
  3. Build desktop with `OPENCODE_CHANNEL=latest` and the same `OPENCODE_VERSION`; verify bundled CLI hash and
     version inside `resources/`.
  4. Package NSIS installer with electron-builder; smoke-test `win-unpacked/KikiCode.exe`; verify updater UI
     with the mock GitHub server (section 4).
  5. Copy only the installer to staging, regenerate CLI zip from the **same** built CLI exe, write
     `SHA256SUMS`, update release notes with real sizes/checksums, and update `WORKLOG.md`.
  6. Clean intermediates, amend the commit if anything in the repo changed, verify disk budget and clean tree,
     and wait for the operator's explicit command before creating/pushing the repo or publishing a release.
- Publishing (only after explicit command): create `kiki-koteyka/KikiCode`, push `main`, create tag
  `v<version>`, publish GitHub Release with the release notes as body and all staged assets attached
  (`kikicode-desktop-win-x64.exe`, `kikicode-cli-win-x64.zip`, `SHA256SUMS`). Never upload secrets or
  environment files.

## 2. Critical build, channel and startup rules

- **CLI release channel is `latest`.** `OPENCODE_CHANNEL=latest` is mandatory for release CLI builds. The CLI
  service channel recognizes `latest`, `dev`, `beta`, `next` (→ stable port `0xc0ee`, Windows `0x70ee` = 28910,
  `service.json`). An unknown channel such as `prod` falls into the custom hash block `5000–8999`, writes
  `service-prod.json` and listens on the wrong port; the desktop waits forever on the `LoadingSplash` wordmark
  (a thin outlined KIKICODE — that is the splash animation, not a broken logo). `OPENCODE_CHANNEL=prod` is
  accepted only by desktop scripts, where `latest` also maps to prod identity — use `latest` everywhere for
  release builds.
- **CLI build** (from repo root, PowerShell or shell with env vars):
  ```powershell
  $env:OPENCODE_CHANNEL = "latest"; $env:OPENCODE_VERSION = "0.1.0-kiki.N"
  bun run packages/cli/script/build.ts --single --skip-install --outdir=dist
  # output: packages/cli/dist/cli-windows-x64/bin/opencode.exe
  # verify: ...\opencode.exe --version  ->  kikicode v0.1.0-kiki.N
  ```
  Without `--skip-web-ui` the build also builds `packages/app` and embeds the web UI; remove generated
  `packages/app/dist` afterwards.
- **Desktop build** (Windows): the desktop build resolves the CLI from package
  `@opencode/cli-windows-x64-baseline`, so temporarily create a directory junction:
  ```powershell
  New-Item -ItemType Junction -Path packages\cli\dist\cli-windows-x64-baseline -Target packages\cli\dist\cli-windows-x64
  # from packages/desktop, with OPENCODE_CHANNEL=latest and OPENCODE_VERSION=0.1.0-kiki.N:
  bun run script/build.ts
  # output: packages/desktop/out + resources/opencode-cli.exe + resources/opencode-cli.version
  cmd /c rmdir packages\cli\dist\cli-windows-x64-baseline   # remove junction only; never recurse into target
  ```
  Verify `resources/opencode-cli.exe` has the same size and MD5/SHA-256 as
  `packages/cli/dist/cli-windows-x64/bin/opencode.exe`, and `resources/opencode-cli.version` equals the
  version. `latest` gives prod identity: productName `KikiCode`, appId `com.kikicode.desktop`, prod icons;
  `dev` (default when env is unset) gives `com.kikicode.desktop.dev` and dev icons. Never mix a prod-built
  `out` with unpackaged dev Electron (`electron.exe packages/desktop`) — the channel/identity mismatch leaves
  the window blank/stuck. Use packaged `win-unpacked/KikiCode.exe` for prod smoke tests, or rebuild dev-channel
  `out` + dev CLI for the unpackaged shortcut.
- **Packaging** (from `packages/desktop`, takes minutes and uses 7za; make sure `lighthouse` dependency is
  present; delete old `dist` first):
  ```powershell
  $env:OPENCODE_CHANNEL = "latest"; $env:OPENCODE_VERSION = "0.1.0-kiki.N"
  $env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
  bun x electron-builder --win nsis --x64 --publish never --config electron-builder.config.ts
  ```
  Use `--win nsis --x64` (not `--win x64`, which fails with "Unknown target: x64"). Output:
  `packages/desktop/dist/kikicode-desktop-win-x64.exe` plus `win-unpacked/`. Check
  `dist/win-unpacked/resources/opencode-cli.exe` matches the CLI exe and its `.version` file is right.
- **Staged CLI cache.** The desktop stages its bundled CLI under
  `%APPDATA%\com.kikicode.desktop\cli\<version>-<arch>\` (e.g. `0.1.0-kiki.35-x64`) using `cli-stage.ts`. Each
  staged executable has a `.source.json` stamp with the bundled source's size/mtime and the copy's SHA-256;
  `stageCli` reuses it only while the source stamp and the staged file hash still match, otherwise it restages
  from the bundled CLI. A rebuild of the same version with a fixed CLI therefore replaces the stale copy on
  the next launch. If a smoke test still looks wrong, delete `%APPDATA%\com.kikicode.desktop\cli` (test app
  data only) or bump the version; check `%APPDATA%\com.kikicode.desktop\logs\<timestamp>\main.log` for
  `v2 CLI staged executable reused` vs `v2 CLI executable staged`. Also remove `updates/` test downloads and
  stale `%USERPROFILE%\.local\state\kikicode\service.json` when resetting a test. Never wipe user config/data
  under `~/.config/kikicode` / `~/.local/share/kikicode` as a "fix".
- **Slow splash / stale service registration.** The loading splash shows while desktop waits for the service
  on 28910. A leftover `~/.local/state/kikicode/service.json` naming a dead PID used to stall startup behind
  the 5 s spawn delay and probe timeout; `packages/client/src/effect/service.ts` and
  `packages/client/src/promise/service.ts` now ignore a registered PID that is not running and start a fresh
  contender immediately. Keep both clients in sync, keep their "starts immediately when the registration
  names a dead process" tests, and never reintroduce a wait on a dead registration. A cold first launch of a
  freshly built ~265 MB CLI can still take seconds while antivirus scans it; warm launches should reach
  `/api/info` quickly (packaged builds add ~2–3 s for staged CLI copy/SHA-256 validation).
- **Smoke test what you ship.** Start packaged `win-unpacked/KikiCode.exe` (with
  `--remote-debugging-port=9222` only when a CDP check needs it) or install per-user; confirm the window title
  `KikiCode`, service on `http://127.0.0.1:28910`, `/api/info` version equals `OPENCODE_VERSION`, UI loads
  (no stuck splash), and the bundled CLI path/version is the new one. Confirm the official OpenCode on
  `:28894` is still alive. For the operator's shortcut `KikiCode Desktop.lnk`, verify it launches a working
  build (unpackaged dev shortcut needs dev-channel `out` + matching CLI; otherwise point it to a packaged /
  installed prod app) and taskbar shows `KikiCode Desktop`. Clean up test processes and ports afterwards.

## 3. KikiCode product map and invariants

- **Identity and isolation.** Own roots: `~/.config/kikicode`, `~/.local/share/kikicode`,
  `~/.cache/kikicode`, `~/.local/state/kikicode`. CLI name `kikicode`; desktop app id
  `com.kikicode.desktop` (installer per-user to `%LOCALAPPDATA%\Programs\com.kikicode.desktop`); deep link
  `kikicode://`; desktop "Install CLI" target `~/.kikicode/bin/kikicode`. Shared OpenCode config
  `~/.config/opencode` is a lower-priority config layer only (providers, agents, skills, MCP); KikiCode config
  and agents override it. OpenCode session DB sharing is described below. Never introduce upstream
  opencode.ai update checks or install official OpenCode binaries.
- **Prompt engine (Auto JB).** `packages/util/src/kiki-prompt.ts`, `kiki-jailbreaks.ts`; state
  `~/.config/kikicode/kiki/prompt.json`; user prompt profiles are markdown files in
  `~/.config/kikicode/kiki/prompts/` (built-in `kiki-spec`, up to 256 user profiles). These are **prompt
  profiles, not OpenCode agents** — never rename/merge the directory with `~/.config/kikicode/agents`, which is
  the real custom-agent store. State is `{ enabled, global, model }`: **Global profile** (`global`) always goes
  first (default `kiki-spec`; any profile id; missing/invalid falls back to Kiki Spec) and **Model profile**
  (`model`) is appended after it — `auto` matches `scope: model` tokens against `<providerID>/<modelID>`
  (case-insensitive, longest token wins), `none` adds nothing, or an explicit profile id is used manually; a
  model profile equal to the global id is included once. When no token matches, `auto` falls back to the
  closest model-scoped profile by name/token similarity (typos, renamed aliases; anchored on a distinctive
  shared/fuzzy word, never an unrelated profile) and reports `modelMatch: "nearest"`, otherwise global only. There is **no custom prompt text and no extra-profile
  stack**; legacy `profile` (non-auto) maps to `global`, old `extra`/`content` are ignored. Config is re-read
  per request. On = inject `<kiki-prompt>` into every model request and suppress project `AGENTS.md` discovery.
  Jailbreaks from GitHub (`togg53192-cmd/jailbreaks`, no license) are fetched at runtime only — never vendored;
  parse tarball in memory, never execute contents; each synced prompt becomes `jb-*` markdown, names from README
  aliases (disambiguate duplicates by filename variant/folder), clean `match` slugs only (dotted/dashed/compact/
  family fallback; no folder names or n-gram junk), tracked in `~/.config/kikicode/kiki/jailbreaks.json`; sync
  overwrites/removes only tracked files so user profiles stay intact; modal shows model name over repo folder,
  tokens searchable but hidden, single radio choice + `Selected (N)` + one Apply that sets the model profile (or
  returns it to `auto` when none is selected). Settings → KikiCode section order is exactly: **Appearance →
  Prompt engine (Auto JB) → Free models → Agents & subagents → Transfer data**. Prompt engine rows: Inject…,
  **Global profile**, **Model profile**, Resolved set, Jailbreaks from GitHub. The composer Auto JB split
  control has a right-side chevron that opens a compact **centered** card above it (Auto JB switch, Global
  profile, Model profile with live match explanation, resolved summary/character count, «All settings»); no
  custom textarea and no stack chips. Match the approved mock `C:\KikiCode\research\auto-jb-mini\auto-jb-mini.html`.
- **Free models / version spoof.** `packages/util/src/kiki-upstream.ts`; config
  `~/.config/kikicode/kiki/upstream.json` (`spoof`, missing file = on); env `KIKICODE_SPOOF=0/1` beats config,
  `KIKICODE_SPOOF_VERSION` overrides the presented version. Outbound `App.useragent()` presents
  `opencode/latest/<upstream>/<client>` while on; upstream latest is fetched from
  `https://registry.npmjs.org/@opencode/cli/latest` at startup and every 6 h (5 s timeout, fallback `2.5.1`).
  Turning spoof off sends KikiCode's real version and breaks free models (HTTP 426 `UpgradeRequired`) — that is
  expected, not a bug. Kiki Route (Cloudflare/WARP/Tor rotation, curl-impersonate, fallback rerouting, quota
  tricks) is removed; never reintroduce quota bypass or egress rotation.
- **Appearance.** `packages/util/src/kiki-appearance.ts`, `kiki-appearance-colors.ts`; config
  `~/.config/kikicode/kiki/appearance.json` (`background`, `accent` hexes, optional). Presets live in
  `Presets` in `kiki-appearance-colors.ts` and flow automatically to the Settings dropdown, `/_kiki/appearance`
  and `kikicode kiki appearance --preset <id>`; add new presets there (never hardcode counts in UI/docs).
  Background seeds a full contrast-safe semantic palette in a late `:root` override; accent drives the blue
  ramp/semantic tokens/buttons/selection. `public/oc-theme-preload.js` applies cached CSS before first paint.
  **No PWA service worker**: upstream Workbox is intentionally removed; `public/sw.js` is a self-destruct
  worker that unregisters leftovers and clears old caches. Do not reintroduce service-worker/updater-prompt
  behavior; the local web UI never offers updates (`if (!ctx.desktop) return` in updater renderer).
- **Agents & subagents.** `packages/util/src/kiki-agents.ts`, `packages/app/src/settings/kikicode/agents.tsx`;
  custom agents are markdown files in `~/.config/kikicode/agents/<id>.md`; built-ins cannot be deleted but can
  be disabled via override. HTTP side-channel `/_kiki/agents` (+ `/remove`, `/builtin`); CLI/TUI reflect the
  same state. Keep model-matched agent suggestions pinned under Suggested with `Kiki` agent.
- **Transfer data / migration.** `packages/util/src/kiki-migrate.ts`,
  `packages/app/src/settings/kikicode/migrate.tsx`. Categories: `settings`, `credentials`, `sessions`,
  `agents`, `extensions`, `models`, `prompts`. OpenCode sources are read-only; targets are KikiCode's own
  roots. Existing KikiCode files and DB are backed up first under
  `~/.config/kikicode/migrate-backup/<timestamp>/` (DB via `VACUUM INTO`). DB categories open OpenCode's
  `opencode.db` read-only WAL-safe, upsert only shared columns by primary key; skip `session_inbox`, `job`,
  `event` and OpenCode-only tables; never copy `service.json`; re-runs merge snapshot sync; item-level
  selection supported. HTTP: `GET/POST /_kiki/migrate`.
- **OpenCode session sources.** `packages/core/src/database/kiki-sources.ts` attaches
  `<data>/opencode/opencode.db` read-write as `oc` and installs TEMP VIEWs + INSTEAD OF triggers over the 19
  shared tables so sessions/messages/projects/credentials from both DBs share one list; writes route by
  ownership (session-scoped rows go to `oc` when the session lives there, otherwise main; new `session_v2`
  inserts go main; project/credential rules as documented in `KIKICODE.md`). `KIKICODE_SOURCES=0` disables the
  merge. Recovery/startup claim code must only consider rows in `main.session_v2` (`SessionStore.listSuspended`,
  `releaseOrphanedChildClaims`) so OpenCode sessions are never adopted. `Session.Info.source` is
  `"kikicode"` or `"opencode"`; `GET /_kiki/sessions/sources` lists KikiCode-owned session ids. Database
  rewrite for UPSERT-on-view lives in `EffectSQLiteSession.execute`; treat this as high-risk code and test both
  databases' write routing whenever touching it. `rewriteQuery` only rewrites `ON CONFLICT` to the sibling
  `__kiki_*` views while `KikiSources.isActive()` is true; `installSources` keeps it false unless the
  OpenCode database was attached and the TEMP views/triggers installed. Never rewrite without those views —
  fresh installs without an OpenCode database otherwise fail every project insert with a 500.
- **CLI/TUI.** CLI commands `kikicode kiki status|appearance|spoof|on|off|global|model|profiles|jailbreaks ...`
  and HTTP side-channel `/_kiki/*` (authenticated with normal server credentials). TUI slash command is
  `/kikicode` only (the old `/kiki` alias was removed); dialog `packages/tui/src/component/dialog-kikicode.tsx`
  groups Switches (Auto JB, Version spoof), Global profile, Model profile (Auto/None/profiles), Jailbreaks. TUI metadata row has a clickable
  `Auto JB on/off` control (`packages/tui/src/component/prompt/metadata.tsx`) synced to the same config.
  TUI logo `packages/tui/src/logo.ts` draws KIKICODE; keep wordmark geometry consistent with
  `packages/ui/src/components/logo.tsx`, `packages/app/src/new-session/wordmark.tsx` and About
  `animated-wordmark.tsx`.
- **Branding and icons.** App/UI name is KikiCode; B2 "Grid" pixel-K icon (512 canvas, `#131010` bg, white
  grid, two `#5A5858` weak blocks) is applied to all checked-in desktop/web/PWA/iOS/Android/social assets;
  wordmark is KIKICODE with official weak counter shadows. Do not reintroduce old OpenCode logos/wordmarks or
  OpenCode app-level strings in UI/locales/metadata. Notification icons use the local
  `./favicon-96x96-v3.png` — never remote `opencode.ai/favicon...` URLs. Keep intentionally: `@opencode/*`
  package names, OpenCode provider/model names, `~/.local/share/opencode` DB path, MIT `LICENSE`/`NOTICE` and
  upstream attribution links. KikiCode is not affiliated with or endorsed by OpenCode.

## 4. Updates (GitHub Releases) — hard requirements

- **Feed:** `https://api.github.com/repos/kiki-koteyka/KikiCode/releases?per_page=100` (published release list,
  drafts ignored, prereleases included and picked/sorted by semver; `/releases/latest` is NOT used because it
  skips prereleases and KikiCode versions `0.1.0-kiki.N` are semver prereleases). Override API base with
  `KIKICODE_UPDATE_API`. Packaged builds have the updater enabled; unpackaged dev runs only when
  `KIKICODE_UPDATE=1`. Never read opencode.ai changelog/update feeds, never use official OpenCode installers.
- **Code map:** `packages/gui-plugins/src/updater/github.ts` (API types/fetch, semver with `-kiki.N`, asset
  pick, `SHA256SUMS` parse, Markdown→text), `platform.ts` (download/verify/install/external),
  `machine.ts` (state machine: startup check, every 10 min, silent re-check on install), `main.ts` (lifecycle,
  persistence `ready`, native menu dialog with changelog), `actions.tsx` (check/install dialogs and toasts),
  `renderer.tsx` (Settings page, titlebar pill, menu command), `whats-new.tsx` (What's New between previous and
  current versions), i18n en/ru; contract `packages/plugin/src/gui/updater.ts` (`Updater`, `UpdaterState`,
  `UpdaterRelease`, `release` Ipc method; TSDoc required by sdk-docs).
- **Flow:** newer semver → pick `kikicode-desktop-win-x64.exe` (or arm64 asset) + mandatory `SHA256SUMS`
  asset → download to `<userData>/updates/<version>/` as `.part`, compute SHA-256, compare, atomically rename
  and reuse cached file if hash matches; mismatch removes `.part` and errors. Missing install asset falls back
  to opening the GitHub Release page (`download-required`). Release `body` is cleaned with `releaseNotesText`
  and shown before install in the update dialog and after restart in What's New. Install runs the NSIS
  installer detached with `--updated /S /NCRC --force-run` and quits after `before-quit`; failures keep the
  current app alive and return a retryable state. `SHA256SUMS` comes from the same release: state plainly it
  verifies integrity, not publisher authenticity (installer currently unsigned).
- **Assets contract:** release assets must be named exactly `kikicode-desktop-win-x64.exe` (arm64:
  `kikicode-desktop-win-arm64.exe`), `kikicode-cli-win-x64.zip`, `SHA256SUMS`. The CLI zip/web UI are updated
  manually; the web UI never shows updater UI.
- **Tests:** from `packages/gui-plugins`, `bun test src/updater` (baseline 80 pass across 5 files); add
  parser/version/checksum/notes tests in `github.test.ts`. UI testing pattern: start the mock updater server
  (outside repo) on `127.0.0.1:4988`, run packaged `win-unpacked/KikiCode.exe` or dev Electron with
  `KIKICODE_UPDATE=1` and `KIKICODE_UPDATE_API=http://127.0.0.1:4988/repo`, drive CDP, verify requests
  (`/releases?per_page=100`, `SHA256SUMS`, installer), changelog dialog, Later button; never leave mock env vars
  or test downloads in the operator's real app data. Before the first GitHub Release exists, the releases API
  returns 404/empty ("No published KikiCode releases yet"); test that missing-release path too. Staging a new
  version prunes older `<userData>/updates/<version>/` directories.

## 5. Localization, settings and UI rules

- **No hardcoded visible English** in production code: every visible label/title/placeholder/tooltip/toast/
  empty state/error/accessible label/menu/dialog must use an i18n key in `en.ts`. For KikiCode-specific
  features maintain both `en.ts` and `ru.ts` (and updater en/ru); keep other locales untouched unless asked.
  Follow `language.plural(baseKey, count, params)` for count-sensitive copy — never pass `.one`/`.few`/`.many`/
  `.other` variants to `language.t(...)` or branch on locale in components. Preserve existing English copy
  byte-for-byte when migrating; never change English keys/text just for translation.
- **Settings** use existing settings primitives/components (`SettingsList`, switches, dialogs, modal
  pickers) in `packages/app/src/settings/kikicode/`. Keep the Settings → KikiCode order above and keep
  Prompt engine rows consistent with the UI already shipped. New settings must persist in KikiCode config,
  apply live where possible, and survive restarts.
- **All three surfaces:** implement user-visible changes in TUI + web UI + desktop unless the operator
  explicitly narrows scope. Desktop-only behavior (updater, native menus) must still degrade gracefully in the
  browser web UI (never render broken controls).
- **Files/UI:** Solid best practices; no `createEffect`/`createRenderEffect`/`createComputed` imports in
  `packages/gui-plugins/src` (SDK wraps them); don't destructure props; use `<Show>`/`<For>`; wrap lazy chunks
  in Suspense and preload on idle; use `uuid()` from `@opencode/util/uuid` not `crypto.randomUUID()`; use
  `Loader` for non-AI loading, dot-matrix `Spinner` only for AI activity; font roles from design system;
  scroll containers with `min-h-0 overflow-y-auto` and `data-scrollable` (menus via `MenuScroll`). Read
  `packages/app/AGENTS.md`, `packages/desktop/AGENTS.md`, `packages/gui-plugins/AGENTS.md` for detailed local
  rules.

## 6. Checks, tests and baseline

- Tests cannot run from repo root (guard exits 1). Run from package directories. Re-verify the known baseline
  and report new failures loudly; do not call a known failure "all green":
  - `packages/util`: `bun test` (whole package, 28 files) → baseline ~180–183 pass, 1 skip; the known
    pre-existing `observability-otlp` test can time out at 5 s (sometimes passes). The `test/`-only subset
    (`bun test test/`, ~70 tests) shows the same timeout. Windows temp cleanup in `kiki-migrate.test.ts`
    retries EBUSY. Kiki focus tests are `test/kiki-*.test.ts`.
  - `packages/gui-plugins`: `bun test src/updater` (80 pass); `bun run typecheck:tsc` has ~9 known
    pre-existing `lighthouse` errors in untouched files — compare before/after so no new errors in your files.
  - `packages/desktop` typecheck has ~12 known pre-existing errors (`@hona/strobe`, `lighthouse`); touched
    files must be clean. `packages/plugin`, `packages/app`, `packages/util`, `packages/tui`,
    `packages/server` typecheck `bun run typecheck:tsc` should be 0.
  - Root `bun script/sdk-docs.ts` → 0 problems (TSDoc required for every exported GUI SDK declaration).
  - Lint changed files with oxlint: `0 warnings, 0 errors`; `packages/gui-plugins` `bun run lint:changed`
    where available. Never introduce new warnings in files you touch.
  - `git ls-files` hygiene: no `dist/`, `out/`, `node_modules/`, `.map`, `.env`, `service.json`, logs,
    generated release assets, secrets/tokens, user-specific temp paths or research notes tracked. Scan diff for
    API keys/tokens. Keep `LICENSE` and `NOTICE`.
- After code/doc changes: update `KIKICODE.md` / `README.md` / `README.ru.md` / release notes when behavior,
  artifact names, commands or counts change; amend the single commit; run checks; clean generated files; measure
  disk; write `WORKLOG.md` last.

---

## Upstream OpenCode rules (apply to shared internals where not overridden above)

- After changing the public Protocol or Server `HttpApi`, run `bun run generate` from `packages/client`. Do not edit generated client files directly.
- Keep runtime dependencies directed from Schema to Core and Protocol, then from Core and Protocol to Server. Client runtime code may depend on Schema and Protocol but never Core or Server; `sdk` composes Client, Core, and Server.
- This repository does not use Changesets. Do not add `.changeset` files; follow the existing release workflow instead.
- The default branch is `dev`. Base branches and worktrees on `origin/dev`, target PRs at `dev`, and diff against `origin/dev` unless told otherwise.

## Live TUI Testing

- Run `bun run dev:live` from a development worktree to test its TUI against the currently elected `opencode` background server and live sessions.
- Pass a directory after the script when needed, for example `bun run dev:live /path/to/project`.
- The script discovers the server with `opencode service status`, injects its private local credential from `opencode service get password`, and uses the `dev` TUI storage channel so tabs and other client-local state match the installed client.
- Prefer `dev:live` over plain `bun run dev` for this workflow. An implicit managed-service connection may replace the live server when the worktree client version differs; explicit `--server` warns and continues without replacing it.

## Live Desktop Diagnostics

- When attaching Playwright to a running desktop app, use `chromium.connectOverCDP(endpoint, { noDefaults: true })`.
- Without `noDefaults`, Playwright applies light-mode media emulation during attachment. An app following the system theme then flashes light until the connection closes. The option also preserves the existing focus and other media preferences.
- Do not emulate a color scheme or reduced-motion preference on the user's live window unless explicitly requested; use an isolated test context for those scenarios.

## TUI Stories

- When a user asks for a TUI story, add a fixture-driven story under `packages/tui/src/feature-plugins/system/storybook` and register it in `index.tsx`.
- Render the real production component rather than a visual copy. Keep submissions and other side effects local to the story so it is safe to explore repeatedly.
- Expose the meaningful state dimensions through story keybindings and list them in `StoryFooter`; include a reset command when combinations can leave the fixture in a confusing state.
- Run a specific story with `OPENCODE_STORY=<story-id> bun run dev:live` from the development worktree, and exercise narrow and wide terminal sizes when layout is relevant.

## TUI Theme Tokens

- Choose theme tokens by semantic role, not by their current color. Do not use raw `theme.hue` values or borrow an unrelated semantic token to achieve a preferred appearance.
- Use `text.feedback` and `background.feedback` only for outcome or status feedback such as errors, warnings, success messages, and informational messages. Use `formfield` states for form-control text, ordinals, and selection markers, and `action` states for actions.
- If the theme does not expose a token for the required semantic role, extend the theme schema, defaults, resolution, and types with that role before using it in a component. Do not repurpose the nearest-looking existing token.
- When changing the public theme token surface, verify the built-in light and dark defaults and the custom-theme fallback path in addition to the affected TUI component.

## Branch Names

Use a short branch name of at most three words, separated by hyphens. Do not use slashes or type prefixes such as `feat/` or `fix/`.

Examples: `session-recovery`, `fix-scroll-state`, `regenerate-sdk`.

## Commits and PR Titles

Use conventional commit-style messages and PR titles: `type(scope): summary`.

Valid types are `feat`, `fix`, `docs`, `chore`, `refactor`, and `test`. Scopes are optional and must be a single `[a-zA-Z0-9-]+` package or area name (for example `core`, `opencode`, `tui`, `app`, `desktop`, `sdk`, or `plugin`). Do not use comma-separated or multi-package scopes such as `feat(app,desktop):` — pick the primary package or omit the scope.

Examples: `fix(tui): simplify thinking toggle styling`, `docs: update contributing guide`, `chore(sdk): regenerate types`.

## Pull Requests

- Before opening or updating a PR, load the `pull-request` skill in `.opencode/skills/pull-request`.
- Always use `.github/pull_request_template.md` verbatim, keeping all five required `###` headings (`### Issue for this PR`, `### Type of change`, `### What does this PR do?`, `### How did you verify your code works?`, `### Checklist`), checking at least one `Type of change` box and both `Checklist` boxes. Keep the write-up brief.
- `fix`, `chore`, and `test` PRs must reference an existing issue (`Closes #<number>` or `Fixes #<number>`) under `### Issue for this PR`; `feat`, `docs`, and `refactor` PRs are exempt.
- Keep each PR focused on one logical change. Split large or multi-feature diffs before opening; review automation closes oversized multi-feature PRs.
- For UI changes, include before/after screenshots or a short recording when practical.

## Style Guide

### General Principles

- Keep things in one function unless composable or reusable
- Validate unknown values once at the boundary that owns them. Pass typed values inward instead of repeating `typeof value === "object"` and property-existence checks. Do not defensively revalidate values already guaranteed by a schema, constructor, or internal type.
- Do not extract single-use helpers preemptively. Inline the logic at the call site unless the helper is reused, hides a genuinely complex boundary, or has a clear independent name that improves the caller.
- Before adding complexity for a speculative or vanishingly unlikely race or security edge case, explain the concrete failure mode, likelihood, and complexity cost to the user and get their buy-in. Do not silently expand scope for theoretical robustness.
- Avoid `try`/`catch` where possible
- Avoid using the `any` type
- Use Bun APIs when possible, like `Bun.file()`
- Rely on type inference when possible; avoid explicit type annotations or interfaces unless necessary for exports or clarity
- Prefer functional array methods (flatMap, filter, map) over for loops; use type guards on filter to maintain type inference downstream
- In `src/config`, follow the existing self-export pattern at the top of the file (for example `export * as ConfigAgent from "./agent.js"`) when adding a new config module.
- In Effect generators, bind services to named variables before calling methods. Do not use nested service yields such as `yield* (yield* Foo.Service).bar()`.

Reduce total variable count by inlining when a value is only used once.

```ts
// Good
const journal = await Bun.file(path.join(dir, "journal.json")).json()

// Bad
const journalPath = path.join(dir, "journal.json")
const journal = await Bun.file(journalPath).json()
```

### Destructuring

Avoid unnecessary destructuring. Use dot notation to preserve context.

```ts
// Good
obj.a
obj.b

// Bad
const { a, b } = obj
```

### Imports

- Never alias imports. Do not use `import { foo as bar } from "..."` or renamed imports like `resolve as pathResolve`.
- Never use type-position `import("...")` references such as `Schema.declare<import("@opencode/plugin/effect/plugin").Plugin["effect"]>`. Only when two imports genuinely collide on a name and no other option exists, an aliased type import (`import type { Plugin as PluginDefinition } from "..."`) is permitted as a last resort — still strongly preferred not to.
- Never use star imports. Do not use `import * as Foo from "..."` or `import type * as Foo from "..."`.
- If a namespace-style value is needed, import the module's own exported namespace by name, for example `import { Project } from "@opencode/core/project"`, then reference `Project.ID`.
- Prefer dynamic imports for heavy modules that are only needed in selected code paths, especially in startup-sensitive entrypoints. Destructure dynamic import bindings near the top of the narrowest scope that needs them so they read like normal imports. Avoid inline chains such as `await import("./module").then((mod) => mod.value())` or `(await import("./module")).value()`. Keep branch-specific imports inside the branch that needs them to preserve lazy loading.

### Variables

Prefer `const` over `let`. Use ternaries or early returns instead of reassignment.

```ts
// Good
const foo = condition ? 1 : 2

// Bad
let foo
if (condition) foo = 1
else foo = 2
```

### Control Flow

Avoid `else` statements. Prefer early returns.

```ts
// Good
function foo() {
  if (condition) return 1
  return 2
}

// Bad
function foo() {
  if (condition) return 1
  else return 2
}
```

### Complex Logic

When a function has several validation branches or supporting details, make the main function read as the happy path and move supporting details into small helpers below it.

```ts
// Good
export function loadThing(input: unknown) {
  const config = requireConfig(input)
  const metadata = readMetadata(input)
  return createThing({ config, metadata })
}

function requireConfig(input: unknown) {
  ...
}
```

- Keep helpers close to the code they support, below the main export when that improves readability.
- Do not over-abstract simple expressions into many single-use helpers; extract only when it names a real concept like `requireConfig` or `readMetadata`.
- Do not return `Effect` from helpers unless they actually perform effectful work. Synchronous parsing, validation, and option building should stay synchronous.
- Prefer Effect schema helpers such as `Schema.UnknownFromJsonString` and `Schema.decodeUnknownOption` over manual `JSON.parse` wrapped in `Effect.try` when parsing untrusted JSON strings.
- Add comments for non-obvious constraints and surprising behavior, not for obvious assignments or control flow.

### Schema Definitions (Drizzle)

Use snake_case for field names so column names don't need to be redefined as strings.

```ts
// Good
const table = sqliteTable("session", {
  id: text().primaryKey(),
  project_id: text().notNull(),
  created_at: integer().notNull(),
})

// Bad
const table = sqliteTable("session", {
  id: text("id").primaryKey(),
  projectID: text("project_id").notNull(),
  createdAt: integer("created_at").notNull(),
})
```

### Experimental API

- An experimental endpoint lives at `/api/experimental/<group>/...`, its OpenAPI identifier is `experimental.<group>.<method>`, and it lands in the SDK as `client.experimental.<group>.<method>`. Its description says "Experimental: may change without compatibility guarantees."
- `packages/protocol/test/experimental-identifiers.test.ts` enforces the path and identifier match in both directions; the SDK namespace follows from the path.
- An experimental field or parameter on a stable endpoint goes under an `experimental` key (`experimental.<name>`), the same way config does (`config.experimental.*`).
- New endpoints and new default behaviors start experimental.
- To graduate one, move the route out of `/api/experimental`, drop the `experimental.` prefix, and note it in `CHANGELOG.md`.
- Experimental HTTP routes change without aliases: rename or remove the route, then update the callers.
- A breaking move of shipped SDK or plugin API (including moving it under `experimental`) keeps the old path and type names as deprecated aliases of the new ones until the next minor, each marked `@deprecated` with the replacement and "Removed in the next minor". Generated SDK moves get them from the codegen (`compile(..., { aliases: true })` in `packages/client/script/generate.ts`), not by hand.
- Experimental plugin hooks are named `experimental.*` (`experimental.ws.handshake`).

### Feature Flags

- When you open a PR, decide whether the change needs a flag: new user-visible behavior, risky core changes, and anything not ready to release get one; fixes, refactors, docs and tests do not.
- Gate risky behavior, or behavior that lands over several PRs, with a key and a description in `packages/schema/src/config/flag.ts`, and read it with `Flag.enabled("<key>")` from `@opencode/core/flag`.
- Flags default to on in local and dev builds and off in releases, except `optInOnly` flags (such as `todo`), which require an explicit `OPENCODE_FLAGS=<key>` or `experimental.<key>: true` in every build.
- Say in the PR body which flag guards the change. The reserved switches `OPENCODE_FLAGS=all` and `experimental.all_flags: true` skip opt-in-only flags; use `all,-<key>` or `experimental.<key>: false` to opt out within the respective source.
- Ship a feature by deleting its flag and the checks that read it.

## Testing

- Avoid mocks as much as possible, you shouldn't be using globalThis.\* at all unless it's the only option.
- Test actual implementation, do not duplicate logic into tests
- Tests cannot run from repo root (guard: `do-not-run-tests-from-root`); run from package directories such as `packages/core`.
- Before writing or changing tests, read the matching skill in `.opencode/skills`: `unit-tests` (bun test), `tui-tests` (OpenTUI renderer tests), `app-e2e-tests` (Playwright in `packages/app/e2e`) or `component-tests` (Playwright on Lab pages, `packages/lab`). They cover what has made tests slow or flaky in CI.

## Checks

- Run `bun run check` from the repository root as the canonical full lint and type-check verification.
- When changing files in GUI packages (`packages/app`, `packages/desktop`, `packages/gui-plugins`, `packages/plugin/src/gui`, `packages/ui`, `packages/session-ui`), also run `bun run lint:changed`. `bun run check` does not run it, while CI's `typecheck` job runs `bun run lint:changed HEAD^1` and fails on warn-level `anti-slop` oxlint diagnostics.
- During focused iteration, run `bun typecheck` from the affected package directory (for example, `packages/core`). Never run `tsc` directly.
- Local `typecheck` scripts use `bun check`. CI and package publishing run `typecheck:tsc`, which uses the official TypeScript compiler (`@typescript/native`). When the two disagree, `tsc` is the source of truth; reproduce with `bun run typecheck:tsc` from the package directory.
- `bun check` aims to match TypeScript 7.1, not the `7.0.2` that `process.versions.typescript` reports (oven-sh/bun#46536). When `bun check` and `tsc` from the pinned `@typescript/native` report different errors, file a minimal, dependency-free repro at https://github.com/oven-sh/bun/issues, with the output of both. `bun check` writes no declaration files, so declaration-emit errors such as TS5088 or TS2883 are expected to appear only in `tsc`; do not report those.

## Plugin Loading

- Plugins load asynchronously. Server handlers never wait for them (`Plugin.awaitActivation`), never retry until something appears, and never turn slow plugins into a timeout or 503. This applies to reads and to actions such as `generate.*`, `rpc.call`, `vcs.init` and `websearch.query`.
- The server answers with what is loaded now: lists may be empty or partial on a cold Location, and an action whose model, provider or RPC hasn't loaded yet fails with not-found. That is expected, not a bug to fix on the server.
- Clients are responsible for making sure what they need is loaded before they call. Long-lived clients refresh on the matching `*.updated` event (`model.updated`, `agent.updated`, `skill.updated`, `integration.updated`, `plugin.updated`, ...). One-shot clients (CLI commands, ACP, SDK callers) wait on their side, for example by polling `plugin.list` or the entry they need. See `packages/cli/src/services/plugin-startup.ts`.
- Running the hooks that are registered and waiting for their result is fine (for example `hooks.trigger("session", "http.request", ...)`). What is not allowed is waiting for plugins to load first: if the plugin that adds a hook hasn't loaded yet, the call runs without that hook.

## Session Core

- Keep durable events minimal: record irreducible new facts and do not repeat state derivable by folding the ordered aggregate history. Enrich projections and read models with previous or derived state when consumers need self-contained views.
- Keep durable prompt admission separate from model execution. `Session.prompt(...)` publishes `session.inbox.enqueued`, whose projection inserts one durable `session_inbox` row, before scheduling advisory `SessionExecution.wake(sessionID)` unless `resume: false` requests admit-only behavior. Delivery publishes `session.inbox.delivered`; its projection consumes the inbox row and inserts the visible message in the same transaction. `session_inbox` stores only unconsumed work.
- Reusing a Session ID adopts the existing Session. Reusing a user or synthetic inbox item ID is idempotent when Session and type match: the first admission wins and the retried payload, metadata, and delivery mode are ignored, whether the item is still pending or already delivered (reconciled from the projected message without retained enqueue history). Cross-Session or cross-type reuse fails. Control items keep their operation-specific conflict behavior.
- Keep `SessionExecution` process-global and Session-ID based. Its local implementation owns the process-local Session coordinator and discovers placement through `SessionStore` plus `LocationServiceMap.get(session.location)` only when a drain starts; no layer should take a Session ID. Interruption targets the active process-local ownership chain for that Session; interruption of a known but idle or locally unowned Session is a no-op, while the public API rejects an unknown Session.
- Keep `SessionRunner`, model resolution, tool registry, permissions, and filesystem Location-scoped. Omitted `Location.workspaceID` means implicit-local placement; explicit workspace identity remains reserved for future placement semantics.
- Each step is one explicit `llm.stream` call that continues from reloaded history. Do not add an in-memory tool loop.
- Keep local Session drains process-local until clustering is implemented. `SessionRunCoordinator` joins explicit same-Session resumes, coalesces prompt wakeups, and allows different Sessions to run concurrently. A write-ahead execution claim marks a process-local busy period for restart recovery: terminal completion, failure, or user interruption releases it, while shutdown interruption and process death preserve it. Startup recovery resumes claimed Sessions with durable per-execution attempt accounting. Running subagent Jobs own recovery of the children they represent. The claim is a recovery marker, not clustered ownership, fencing, or an exactly-once guarantee.
- Keep delivery vocabulary explicit. Prompts steer by default. At safe step boundaries, steered compaction takes priority up to the first steered move control; other steers retain enqueue order. At an idle boundary, steers take priority; otherwise exactly one queued item delivers before the runner reevaluates continuation. Inbox items may be cancelled or changed between queue and steer before delivery. Promoting new user input resets the selected agent's step allowance; a batch of steers resets it once.
- One step is one logical LLM call; its durable record covers only the model-visible span. Do not write "provider turn", and do not use bare "turn" for a single call: "turn" is reserved for the future assistant-turn unit containing all steps from prompt promotion until the session would go idle.
- Keep event replay ownership separate from clustered Session execution ownership.
