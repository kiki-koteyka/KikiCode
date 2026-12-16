# KikiCode Desktop

The Electron desktop shell for KikiCode. It wraps the local web UI and a bundled KikiCode CLI.

## Development

```bash
bun install
bun dev
```

## Build

`bun run build` prepares `resources/` (icons, metainfo and the bundled CLI) and builds the app into `out/`.
`bun run pack` packages it, unsigned, into `dist/desktop/` at the repository root: a `.app` tarball on macOS,
the unpacked app on Windows, and AppImage/deb/rpm on Linux.

```bash
bun run build && bun run pack
```

Build-time environment:

| Variable | Meaning |
| --- | --- |
| `OPENCODE_CHANNEL` | `dev` (default), `beta`, or `latest` (`prod` is accepted by the desktop scripts and mapped to `latest`; build the CLI with `latest` so its service uses `service.json` and port 28910). Picks the app identity, icons and bundled CLI. |
| `OPENCODE_VERSION` | Version stamped into the app and its packages (KikiCode builds use `0.1.0-kiki.N`). |
| `OPENCODE_TARGET` | `darwin-arm64`, `darwin-x64`, `windows-arm64`, `windows-x64`, `linux-x64`, `linux-arm64`. Defaults to the host. |

The internal `OPENCODE_*` variable names are kept from upstream so the build scripts stay compatible.
For a local build, build `packages/cli` first so `packages/cli/dist` contains the target CLI; otherwise
`bun run build` uses the local CLI source.

Packaged KikiCode desktop builds update themselves from the project's GitHub Releases
(`kiki-koteyka/KikiCode`): the existing Settings → Updates button and titlebar update pill show the release
changelog, download `kikicode-desktop-win-x64.exe`, verify `SHA256SUMS`, and install the NSIS update; after
restart What's New shows the same release notes (see `KIKICODE.md`, "Updates (GitHub Releases)"). Development
runs keep the updater off unless `KIKICODE_UPDATE=1` (`KIKICODE_UPDATE_API` overrides the API base for local
tests). The standalone CLI and web UI do not self-update.
