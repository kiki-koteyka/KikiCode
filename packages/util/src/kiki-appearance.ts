export * as KikiAppearance from "./kiki-appearance.js"

// KikiCode appearance file store (Node side). Pure color math lives in
// kiki-appearance-colors.ts (browser-safe); this module re-exports it and adds
// the `~/.config/kikicode/kiki/appearance.json` persistence used by the CLI and
// the server's `/_kiki/appearance` routes.

import fs from "node:fs"
import path from "node:path"
import { Path } from "./global.js"
import {
  normalizeHex,
  Presets,
  schemeForBackground,
  type Appearance,
} from "./kiki-appearance-colors.js"

export * from "./kiki-appearance-colors.js"

export function filePath(configDir?: string) {
  return path.join(configDir ?? path.join(Path.config, "kiki"), "appearance.json")
}

function readFile(file: string): Appearance {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
    const background = normalizeHex(typeof value.background === "string" ? value.background : undefined)
    const accent = normalizeHex(typeof value.accent === "string" ? value.accent : undefined)
    return {
      ...(background ? { background } : {}),
      ...(accent ? { accent } : {}),
    }
  } catch {
    return {}
  }
}

function writeFile(file: string, settings: Appearance) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body: Appearance = {}
  if (settings.background) body.background = settings.background
  if (settings.accent) body.accent = settings.accent
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(body, null, 2), "utf8")
  fs.renameSync(temp, file)
}

export function makeStore(configDir?: string) {
  const file = filePath(configDir)

  function read(): Appearance {
    return readFile(file)
  }

  function describe() {
    const settings = read()
    const background = settings.background ?? ""
    const accent = settings.accent ?? ""
    return {
      background,
      accent,
      scheme: background ? schemeForBackground(background) : undefined,
      presets: Presets,
      path: file,
    }
  }

  /**
   * Apply a patch: preset id picks a known pair, background/accent accept hex
   * colors, empty string or null clears that field. Unknown hex or preset throws.
   */
  function set(patch: { background?: string | null; accent?: string | null; preset?: string; reset?: boolean }): Appearance {
    const current = read()
    const next: Appearance = { ...current }
    if (patch.reset === true || patch.preset === "default") {
      delete next.background
      delete next.accent
    } else if (patch.preset !== undefined) {
      const preset = Presets.find((item: { id: string }) => item.id === patch.preset)
      if (!preset) throw new Error(`unknown appearance preset: ${patch.preset}`)
      next.background = preset.background
      next.accent = preset.accent
    }
    if (patch.background !== undefined) {
      if (patch.background === null || patch.background === "") delete next.background
      else {
        const hex = normalizeHex(patch.background)
        if (!hex) throw new Error(`invalid background color: ${patch.background}`)
        next.background = hex
      }
    }
    if (patch.accent !== undefined) {
      if (patch.accent === null || patch.accent === "") delete next.accent
      else {
        const hex = normalizeHex(patch.accent)
        if (!hex) throw new Error(`invalid accent color: ${patch.accent}`)
        next.accent = hex
      }
    }
    writeFile(file, next)
    return readFile(file)
  }

  return { file, read, describe, set }
}

const defaultStore = makeStore()

export const describe = () => defaultStore.describe()
export const read = () => defaultStore.read()
export const set = (patch: { background?: string | null; accent?: string | null; preset?: string; reset?: boolean }) =>
  defaultStore.set(patch)
