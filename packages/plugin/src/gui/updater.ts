import { Schema } from "effect"
import { Ipc } from "./core.js"

/**
 * The updater's state, the same in every window.
 * - `disabled`: this build does not update itself.
 * - `idle`: no check has run yet.
 * - `checking`: a check is running.
 * - `downloading`: `version` is downloading.
 * - `ready`: `version` is staged; `install` restarts into it.
 * - `download-required`: `version` needs a manual download; `install` opens it.
 * - `up-to-date`: the last check found nothing newer.
 * - `installing`: `version` is installing.
 * - `error`: the last check or download failed with `message`.
 */
export const UpdaterState = Schema.Union([
  Schema.Struct({ status: Schema.Literal("disabled") }),
  Schema.Struct({ status: Schema.Literal("idle") }),
  Schema.Struct({ status: Schema.Literal("checking") }),
  Schema.Struct({ status: Schema.Literal("downloading"), version: Schema.String }),
  Schema.Struct({ status: Schema.Literal("ready"), version: Schema.String }),
  Schema.Struct({ status: Schema.Literal("download-required"), version: Schema.String }),
  Schema.Struct({ status: Schema.Literal("up-to-date") }),
  Schema.Struct({ status: Schema.Literal("installing"), version: Schema.String }),
  Schema.Struct({ status: Schema.Literal("error"), message: Schema.String }),
])

/** The updater's state; see `UpdaterState`. */
export type UpdaterState = typeof UpdaterState.Type

/**
 * Release metadata shown as the changelog for an available update.
 *
 * @example
 * ```ts
 * const info: UpdaterRelease = { version: "0.1.0-kiki.34", title: "KikiCode 0.1.0-kiki.34", notes: "…", url: "https://github.com/…" }
 * ```
 */
export const UpdaterRelease = Schema.Struct({
  /** Normalized release version, e.g. `0.1.0-kiki.34`. */
  version: Schema.String,
  /** Release title from GitHub Releases. */
  title: Schema.String,
  /** Release body in Markdown, shown in the update changelog dialog. */
  notes: Schema.String,
  /** GitHub release page URL. */
  url: Schema.String,
})

/** Release metadata for the update changelog; see `UpdaterRelease`. */
export type UpdaterRelease = typeof UpdaterRelease.Type

/** The desktop app updater. Its state is app-wide; every window receives the same value. */
export const Updater = Ipc.define({
  id: "updater",
  state: UpdaterState,
  methods: {
    check: { output: UpdaterState },
    /** Restarts into a staged update, or opens the installer download. */
    install: {},
    /** Metadata of the last release found by a check, for the changelog dialog; null when none is available. */
    release: { output: Schema.NullOr(UpdaterRelease) },
  },
  events: {
    /** The app menu asks the focused window to check with in-app feedback (beta builds). */
    check: Schema.Null,
  },
})
