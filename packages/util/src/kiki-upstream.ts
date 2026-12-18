export * as KikiUpstream from "./kiki-upstream.js"

// Latest upstream OpenCode version used for KikiCode's outbound User-Agent.
//
// opencode.ai's free-model gateway rejects older client versions with HTTP 426
// UpgradeRequired and expects the latest upstream version in the User-Agent
// (`opencode/latest/<version>/<client>`). The latest version is looked up from
// the public npm registry at server startup and refreshed periodically; the
// fallback is used until the first successful lookup or while offline.
// The spoof can be switched off in Settings -> KikiCode (persisted in
// <config>/kiki/upstream.json) or forced with KIKICODE_SPOOF=0/1;
// KIKICODE_SPOOF_VERSION overrides the version string without a rebuild.

import fs from "node:fs"
import path from "node:path"
import { Path } from "./global.js"

export const FALLBACK_UPSTREAM_VERSION = "2.5.1"
export const UPSTREAM_VERSION_URL = "https://registry.npmjs.org/@opencode/cli/latest"

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/
const FETCH_TIMEOUT_MS = 5000
const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000

let latest = FALLBACK_UPSTREAM_VERSION
let started = false

export function filePath(configDir?: string) {
  return path.join(configDir ?? path.join(Path.config, "kiki"), "upstream.json")
}

function readSpoofFile(file: string): boolean {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as { spoof?: unknown }
    return value.spoof !== false
  } catch {
    return true
  }
}

function envToggle(): boolean | undefined {
  const raw = process.env.KIKICODE_SPOOF?.trim().toLowerCase()
  if (raw === "1" || raw === "true") return true
  if (raw === "0" || raw === "false") return false
  return undefined
}

export function upstreamVersion() {
  return process.env.KIKICODE_SPOOF_VERSION?.trim() || latest
}

export function setUpstreamVersion(version: string) {
  const value = version.trim()
  if (!SEMVER.test(value)) return false
  latest = value
  return true
}

export function makeStore(configDir?: string) {
  const file = filePath(configDir)

  function read() {
    return readSpoofFile(file)
  }

  function describe() {
    const env = envToggle()
    return {
      spoof: env ?? read(),
      version: upstreamVersion(),
      fallback: FALLBACK_UPSTREAM_VERSION,
      source: env === undefined ? "config" : "env",
      path: file,
    }
  }

  function set(patch: { spoof?: boolean }) {
    if (typeof patch.spoof !== "boolean") throw new Error("spoof must be a boolean")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify({ spoof: patch.spoof }, null, 2), "utf8")
    fs.renameSync(temp, file)
    return read()
  }

  return { file, read, describe, set }
}

const defaultStore = makeStore()

export const spoofEnabled = () => envToggle() ?? defaultStore.read()
export const describe = () => defaultStore.describe()
export const set = (patch: { spoof?: boolean }) => defaultStore.set(patch)
export const file = () => defaultStore.file

export async function refreshUpstreamVersion(): Promise<string> {
  if (process.env.KIKICODE_SPOOF_VERSION?.trim()) return upstreamVersion()
  try {
    const response = await fetch(UPSTREAM_VERSION_URL, {
      headers: { accept: "application/json", "user-agent": "kikicode-upstream-version" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok) return latest
    const data = (await response.json()) as { version?: unknown }
    if (typeof data.version === "string") setUpstreamVersion(data.version)
  } catch {
    // Offline or registry rejected the lookup: keep the last known version.
  }
  return latest
}

export function ensureUpstreamVersionRefresh() {
  if (started) return
  started = true
  void refreshUpstreamVersion()
  const timer = setInterval(() => void refreshUpstreamVersion(), REFRESH_INTERVAL_MS) as { unref?: () => void }
  timer.unref?.()
}
