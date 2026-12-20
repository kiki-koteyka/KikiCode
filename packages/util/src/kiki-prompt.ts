/// <reference path="./markdown.d.ts" />
export * as KikiPrompt from "./kiki-prompt.js"

// KikiCode Prompt Engine.
//
// One switch ("Kiki Prompt", the Auto JB equivalent) that makes every model
// request carry a configurable instruction set instead of relying on the
// workspace AGENTS.md alone. The set has two layers:
//
//   1. Global profile: one baseline profile (Kiki Spec by default, or any
//      built-in/user profile) that always goes first.
//   2. Model profile: "auto" picks a model-scoped profile whose `match` token
//      appears in "<providerID>/<modelID>" (longest token wins), "none" adds
//      nothing, or a specific profile id is used manually. The model profile
//      is appended after the global one (and skipped when it is the same id).
//
// User profiles are markdown files in <config>/kiki/prompts/*.md with an
// optional frontmatter block (id, name, description, scope, match). They are
// re-read on every request, so editing a file applies live.

import fs from "node:fs"
import path from "node:path"
import { Path } from "./global.js"
import bundledSpec from "./kiki/kiki-spec.md" with { type: "text" }

export type ProfileScope = "universal" | "model"

export type Profile = {
  id: string
  name: string
  description: string
  scope: ProfileScope
  match: readonly string[]
  builtin: boolean
  origin: string
  content: string
}

export type ProfileInfo = Omit<Profile, "content"> & { length: number }

export type ModelRef = { providerID?: string; modelID?: string }

export type Stored = {
  enabled?: boolean
  global?: string
  model?: string
}

export type Resolved = {
  /** Global profile followed by the resolved model profile (deduplicated). */
  profiles: ProfileInfo[]
  /** Where the text came from: "profile:<global>" or "profile:<global>+<model>". */
  source: string
  text: string
}

export type ModelMatchKind = "exact" | "nearest"

export type Describe = {
  enabled: boolean
  /** Stored global profile id (falls back to kiki-spec). */
  global: string
  /** "auto", "none", or a profile id. */
  model: string
  resolved: string
  profiles: ProfileInfo[]
  globalProfile: ProfileInfo
  /** Model profile chosen for the requested model (undefined for none/no match). */
  modelProfile?: ProfileInfo
  /** How auto picked modelProfile: exact token or closest fallback. */
  modelMatch?: ModelMatchKind
  text: string
  statePath: string
  profilesDir: string
}

export const AutoProfile = "auto"
export const NoneProfile = "none"
export const DefaultGlobal = "kiki-spec"
const MAX_PROFILES = 256

const BuiltinProfiles: readonly Profile[] = [
  {
    id: "kiki-spec",
    name: "Kiki Spec",
    description: "The Kiki Operating Specification. The default instruction set for every model.",
    scope: "universal",
    match: [],
    builtin: true,
    origin: "builtin",
    content: bundledSpec,
  },
]

export const DefaultProfile = BuiltinProfiles[0]!

function info(profile: Profile): ProfileInfo {
  const { content: _content, ...rest } = profile
  return { ...rest, length: profile.content.length }
}

function clone(profile: Profile): Profile {
  return { ...profile, match: [...profile.match] }
}

/** Parse the small YAML-ish frontmatter used by user profiles. */
export function parseProfileFile(file: string, raw: string): Profile | undefined {
  const text = raw.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n")
  const fallbackId = path.basename(file).replace(/\.md$/i, "")
  let body = text
  let meta: Record<string, string> = {}
  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---", 4)
    if (end !== -1) {
      const head = text.slice(4, end)
      meta = parseFrontmatter(head)
      body = text.slice(end + 4).replace(/^\n/, "")
    }
  }
  const content = body.trim()
  if (!content) return undefined
  const id = sanitizeId(meta.id ?? fallbackId)
  if (!id) return undefined
  const scope: ProfileScope = meta.scope === "model" ? "model" : "universal"
  const match = (meta.match ?? "")
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, "").toLowerCase())
    .filter(Boolean)
  return {
    id,
    name: meta.name?.trim() || id,
    description: meta.description?.trim() || "",
    scope,
    match: scope === "model" ? match : [],
    builtin: false,
    origin: file,
    content,
  }
}

function parseFrontmatter(head: string) {
  return Object.fromEntries(
    head.split("\n").flatMap((line) => {
      const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim())
      if (!match) return []
      const value = match[2]!.trim().replace(/^["']|["']$/g, "")
      return [[match[1]!.toLowerCase(), value] as const]
    }),
  )
}

function sanitizeId(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

function modelKey(model?: ModelRef) {
  if (!model) return ""
  return `${model.providerID ?? ""}/${model.modelID ?? ""}`.toLowerCase()
}

const MatchGenericWords = new Set([
  "the",
  "and",
  "for",
  "with",
  "free",
  "tier",
  "chat",
  "standard",
  "latest",
  "preview",
  "agents",
  "agent",
  "config",
  "jb",
  "jailbreak",
  "jailbreaks",
  "prompt",
  "prompts",
  "small",
  "medium",
  "large",
  "mini",
  "max",
  "pro",
  "fast",
  "slow",
  "new",
  "old",
  "ai",
  "md",
  "txt",
  "build",
  "version",
  "model",
  "models",
  "flash",
  "plus",
  "ultra",
  "lite",
  "nano",
])

function compact(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function words(value: string) {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

function editDistance(a: string, b: string) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length

  let row = Array.from({ length: b.length + 1 }, (_, index) => index)

  for (let i = 1; i <= a.length; i++) {
    const next = [i]

    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1

      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + cost)
    }

    row = next
  }

  return row[b.length]!
}

function lexicalSimilarity(a: string, b: string) {
  const max = Math.max(a.length, b.length)

  return max === 0 ? 0 : 1 - editDistance(a, b) / max
}

function wordSimilarity(a: string, b: string) {
  if (a === b) return 1
  // Numbers must match exactly: version 5 is not a near-match for version 4.
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return 0
  if (a.length <= 2 || b.length <= 2) return 0

  return lexicalSimilarity(a, b)
}

/**
 * Closest-profile score for models whose id has no exact match token (new
 * version, renamed alias, typo). A distinctive shared/fuzzy model word anchors
 * the candidate, then coverage and full-string similarity rank the family.
 */
function closestScore(modelID: string, candidate: string) {
  const modelWords = words(modelID)
  const candidateWords = words(candidate)

  if (modelWords.length === 0 || candidateWords.length === 0) return 0

  let anchor = 0

  for (const word of modelWords) {
    if (word.length < 3 || MatchGenericWords.has(word) || /^\d+$/.test(word)) continue

    for (const other of candidateWords) {
      if (other.length < 3) continue
      const score = wordSimilarity(word, other)
      if (score > anchor) anchor = score
    }
  }

  if (anchor < 0.75) return 0

  let detail = 0

  for (const word of modelWords) {
    let best = 0

    for (const other of candidateWords) {
      const score = wordSimilarity(word, other)
      if (score > best) best = score
    }

    detail += best
  }

  detail /= modelWords.length
  const full = lexicalSimilarity(compact(modelID), compact(candidate))

  return anchor * 0.5 + detail * 0.3 + full * 0.2
}

function closestModel(list: readonly Profile[], modelID: string) {
  let nearest: Profile | undefined
  let nearestScore = 0

  for (const profile of list) {
    if (profile.scope !== "model") continue
    let score = 0

    for (const candidate of [profile.name, profile.id.replace(/^jb-/, ""), ...profile.match]) {
      const current = closestScore(modelID, candidate)
      if (current > score) score = current
    }

    if (score > nearestScore) {
      nearest = profile
      nearestScore = score
    }
  }

  return nearest
}

function matchModel(list: readonly Profile[], model?: ModelRef): { profile: Profile; kind: ModelMatchKind } | undefined {
  const key = modelKey(model)

  if (!key) return undefined

  let matched: Profile | undefined
  let matchedLength = 0

  for (const profile of list) {
    if (profile.scope !== "model") continue

    for (const token of profile.match) {
      if (!token || !key.includes(token)) continue
      if (token.length <= matchedLength) continue
      matched = profile
      matchedLength = token.length
    }
  }

  if (matched) return { profile: matched, kind: "exact" }

  const modelID = model?.modelID?.trim().toLowerCase() ?? ""
  if (!modelID) return undefined
  const nearest = closestModel(list, modelID)

  return nearest ? { profile: nearest, kind: "nearest" } : undefined
}

export function makeStore(configDir: string) {
  const statePath = path.join(configDir, "prompt.json")
  const profilesDir = path.join(configDir, "prompts")
  // Make sure the directory exists before any watcher subscribes to prompt.json,
  // so a fresh profile still gets live instruction updates on the first toggle.
  try {
    fs.mkdirSync(configDir, { recursive: true })
  } catch {}

  function read(): Stored {
    try {
      const value = JSON.parse(fs.readFileSync(statePath, "utf8")) as unknown
      if (!value || typeof value !== "object" || Array.isArray(value)) return {}
      const input = value as Record<string, unknown>
      const state: Stored = {}
      if (typeof input.enabled === "boolean") state.enabled = input.enabled
      if (typeof input.global === "string") state.global = input.global
      // Legacy single-profile config: an explicit active profile becomes the
      // global profile; legacy custom text and extra stacks are not carried over.
      else if (typeof input.profile === "string" && input.profile !== AutoProfile) state.global = input.profile
      if (typeof input.model === "string") state.model = input.model
      return state
    } catch {
      return {}
    }
  }

  function write(state: Stored) {
    fs.mkdirSync(configDir, { recursive: true })
    const temp = `${statePath}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify(state, null, 2), "utf8")
    fs.renameSync(temp, statePath)
  }

  function userProfiles(): Profile[] {
    const out: Profile[] = []
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(profilesDir, { withFileTypes: true })
    } catch {
      return out
    }
    const taken = new Set(BuiltinProfiles.map((profile) => profile.id))
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue
      const file = path.join(profilesDir, entry.name)
      try {
        const parsed = parseProfileFile(file, fs.readFileSync(file, "utf8"))
        if (!parsed || taken.has(parsed.id)) continue
        taken.add(parsed.id)
        out.push(parsed)
        if (out.length >= MAX_PROFILES) break
      } catch {
        // An unreadable profile file is skipped; it never blocks a request.
      }
    }
    return out
  }

  function profiles(): Profile[] {
    return [...BuiltinProfiles.map(clone), ...userProfiles()]
  }

  function enabled() {
    return read().enabled === true
  }

  function globalSelection(state = read(), list = profiles()) {
    const value = state.global
    if (typeof value === "string" && list.some((profile) => profile.id === value)) return value
    return DefaultGlobal
  }

  function modelSelection(state = read(), list = profiles()) {
    const value = state.model
    if (value === AutoProfile || value === NoneProfile) return value
    if (typeof value === "string" && list.some((profile) => profile.id === value)) return value
    return AutoProfile
  }

  function globalProfileFor(state = read(), list = profiles()) {
    const id = globalSelection(state, list)
    return list.find((profile) => profile.id === id) ?? list[0] ?? BuiltinProfiles[0]!
  }

  function modelProfileFor(model?: ModelRef, state = read(), list = profiles()) {
    const choice = modelSelection(state, list)
    if (choice === NoneProfile) return undefined
    if (choice !== AutoProfile) return list.find((profile) => profile.id === choice)
    return matchModel(list, model)?.profile
  }

  function resolve(model?: ModelRef): Resolved {
    const state = read()
    const list = profiles()
    const global = globalProfileFor(state, list)
    const overlay = modelProfileFor(model, state, list)
    const chosen = overlay && overlay.id !== global.id ? [global, overlay] : [global]
    return {
      profiles: chosen.map(info),
      source: `profile:${chosen.map((profile) => profile.id).join("+")}`,
      text: chosen.map((profile) => profile.content.trim()).join("\n\n"),
    }
  }

  function describe(model?: ModelRef): Describe {
    const state = read()
    const list = profiles()
    const global = globalProfileFor(state, list)
    const choice = modelSelection(state, list)
    const matched = choice === AutoProfile ? matchModel(list, model) : undefined
    const overlay =
      choice === NoneProfile
        ? undefined
        : choice === AutoProfile
          ? matched?.profile
          : list.find((profile) => profile.id === choice)
    const resolved = resolve(model)
    return {
      enabled: state.enabled === true,
      global: global.id,
      model: choice,
      resolved: resolved.source,
      profiles: list.map(info),
      globalProfile: info(global),
      modelProfile: overlay ? info(overlay) : undefined,
      modelMatch: matched?.kind,
      text: resolved.text,
      statePath,
      profilesDir,
    }
  }

  function setEnabled(value: boolean) {
    write({ ...read(), enabled: Boolean(value) })
  }

  /** Pick the global profile applied first to every request. */
  function setGlobal(value: string) {
    const id = sanitizeId(value)
    if (!profiles().some((profile) => profile.id === id)) throw new Error(`unknown profile: ${value}`)
    write({ ...read(), global: id })
  }

  /** Pick the model profile: "auto", "none", or a profile id. */
  function setModel(value: string) {
    const raw = value.trim().toLowerCase()
    if (raw === AutoProfile || raw === NoneProfile) {
      write({ ...read(), model: raw })
      return
    }
    const id = sanitizeId(value)
    if (!profiles().some((profile) => profile.id === id)) throw new Error(`unknown profile: ${value}`)
    write({ ...read(), model: id })
  }

  function resetAll() {
    write({})
  }

  return {
    statePath,
    profilesDir,
    state: read,
    enabled,
    profiles,
    globalSelection,
    modelSelection,
    globalProfile: globalProfileFor,
    modelProfile: modelProfileFor,
    resolve,
    content: (model?: ModelRef) => resolve(model).text,
    describe,
    setEnabled,
    setGlobal,
    setModel,
    resetAll,
  }
}

const defaultStore = makeStore(path.join(Path.config, "kiki"))

export const filePath = () => defaultStore.statePath
export const profilesDir = () => defaultStore.profilesDir
export const enabled = () => defaultStore.enabled()
export const profiles = () => defaultStore.profiles()
export const globalSelection = () => defaultStore.globalSelection()
export const modelSelection = () => defaultStore.modelSelection()
export const globalProfile = () => info(defaultStore.globalProfile())
export const modelProfile = (model?: ModelRef) => {
  const profile = defaultStore.modelProfile(model)
  return profile ? info(profile) : undefined
}
export const resolve = (model?: ModelRef) => defaultStore.resolve(model)
export const content = (model?: ModelRef) => defaultStore.content(model)
export const describe = (model?: ModelRef) => defaultStore.describe(model)
export const setEnabled = (value: boolean) => defaultStore.setEnabled(value)
export const setGlobal = (value: string) => defaultStore.setGlobal(value)
export const setModel = (value: string) => defaultStore.setModel(value)
export const resetAll = () => defaultStore.resetAll()
export const modelRef = (providerID?: string | null, modelID?: string | null): ModelRef | undefined => {
  const provider = providerID?.trim() || undefined
  const model = modelID?.trim() || undefined
  if (!provider && !model) return undefined
  return { providerID: provider, modelID: model }
}
