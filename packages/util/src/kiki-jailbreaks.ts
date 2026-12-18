export * as KikiJailbreaks from "./kiki-jailbreaks.js"

// Runtime sync of community jailbreak prompts from GitHub into KikiCode's
// Prompt Engine profiles. Prompts are not vendored into this repository; the
// option downloads the repository archive, converts each prompt into a
// model-scoped prompt profile (`jb-*.md`) inside `<config>/kiki/prompts`, and
// tracks only its own files in `<config>/kiki/jailbreaks.json` so user
// profiles are never overwritten or removed.

import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { Path } from "./global.js"

export const SourceUrl = "https://github.com/togg53192-cmd/jailbreaks"
export const SourceLabel = "togg53192-cmd/jailbreaks"
export const ArchiveUrl = `${SourceUrl}/archive/refs/heads/main.tar.gz`
export const ProfilePrefix = "jb-"

const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024
const MAX_PROMPT_LENGTH = 450_000
const FETCH_TIMEOUT_MS = 30_000

const STOPWORDS = new Set([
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
  "duck",
  "ai",
  "md",
  "txt",
  "build",
  "version",
  "model",
  "models",
  "v1",
  "v2",
  "v3",
  "v4",
  "v5",
])

export type ParsedPrompt = {
  id: string
  name: string
  description: string
  match: string[]
  sourcePath: string
  content: string
}

export type SyncStatus = {
  source: string
  archiveUrl: string
  installed: number
  syncedAt?: string
  sha256?: string
  files: string[]
}

export type SyncResult = SyncStatus & {
  added: number
  updated: number
  removed: number
}

type Manifest = {
  source?: string
  syncedAt?: string
  sha256?: string
  files?: Record<string, string>
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

function kikiDir(configDir?: string) {
  return configDir ?? path.join(Path.config, "kiki")
}

function manifestPath(configDir?: string) {
  return path.join(kikiDir(configDir), "jailbreaks.json")
}

function profilesDir(configDir?: string) {
  return path.join(kikiDir(configDir), "prompts")
}

function readManifest(configDir?: string): Manifest {
  try {
    const value = JSON.parse(fs.readFileSync(manifestPath(configDir), "utf8")) as unknown
    if (!value || typeof value !== "object" || Array.isArray(value)) return {}
    const raw = value as Record<string, unknown>
    const files: Record<string, string> = {}
    if (raw.files && typeof raw.files === "object" && !Array.isArray(raw.files)) {
      for (const [name, source] of Object.entries(raw.files as Record<string, unknown>)) {
        if (typeof source !== "string") continue
        const base = path.basename(name)
        if (base === name && base.endsWith(".md")) files[base] = source
      }
    }
    return {
      source: typeof raw.source === "string" ? raw.source : undefined,
      syncedAt: typeof raw.syncedAt === "string" ? raw.syncedAt : undefined,
      sha256: typeof raw.sha256 === "string" ? raw.sha256 : undefined,
      files,
    }
  } catch {
    return {}
  }
}

function writeManifest(configDir: string | undefined, manifest: Manifest) {
  const file = manifestPath(configDir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(manifest, null, 2), "utf8")
  fs.renameSync(temp, file)
}

export function describe(configDir?: string): SyncStatus {
  const manifest = readManifest(configDir)
  const dir = profilesDir(configDir)
  const files = Object.keys(manifest.files ?? {})
    .filter((name) => {
      try {
        return fs.statSync(path.join(dir, name)).isFile()
      } catch {
        return false
      }
    })
    .sort()
  return {
    source: SourceUrl,
    archiveUrl: ArchiveUrl,
    installed: files.length,
    syncedAt: manifest.syncedAt,
    sha256: manifest.sha256,
    files,
  }
}

function readString(buffer: Buffer, offset: number, length: number) {
  const slice = buffer.subarray(offset, offset + length)
  const end = slice.indexOf(0)
  return slice.subarray(0, end === -1 ? slice.length : end).toString("utf8")
}

/** Minimal ustar reader for GitHub's repository tarballs. */
function extractTarGz(archive: Uint8Array) {
  const tar = gunzipSync(archive)
  const files = new Map<string, string>()
  let offset = 0
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const name = readString(header, 0, 100)
    const sizeText = readString(header, 124, 12).trim()
    const size = Number.parseInt(sizeText || "0", 8)
    if (!Number.isFinite(size) || size < 0) break
    const type = String.fromCharCode(header[156] || 48)
    const prefix = readString(header, 345, 155)
    const fullName = prefix ? `${prefix}/${name}` : name
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    if (dataEnd > tar.length) break
    if ((type === "0" || type === "\0") && fullName) {
      files.set(fullName, Buffer.from(tar.subarray(dataStart, dataEnd)).toString("utf8"))
    }
    offset = dataStart + Math.ceil(size / 512) * 512
  }
  return files
}

function stripRoot(fullName: string) {
  const index = fullName.indexOf("/")
  return index === -1 ? "" : fullName.slice(index + 1)
}

function dotVersions(value: string) {
  return value.replace(/(?<=\d)-(?=\d)/g, ".")
}

function slugifyPhrase(raw: string) {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, "-")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function validMatchToken(token: string) {
  return token.length >= 3 && token.length <= 64 && !/^\d+(\.\d+)*$/.test(token) && !STOPWORDS.has(token)
}

function addPhraseTokens(phrase: string, tokens: Set<string>) {
  const slug = slugifyPhrase(phrase)
  if (!slug) return
  const add = (token: string) => {
    const trimmed = token.replace(/^-+|-+$/g, "")
    if (validMatchToken(trimmed)) tokens.add(trimmed)
  }
  const push = (base: string) => {
    add(base)
    const dashed = base.replaceAll(".", "-")
    add(dashed)
    add(dotVersions(dashed))
  }
  push(slug)
  if (/-(\d+(?:\.\d+)?)(?=$|-)/.test(slug)) push(slug.replace(/-(\d)/, "-v$1"))
  if (/^[a-z]+-\d/.test(slug)) push(slug.replace(/^([a-z]+)-/, "$1"))
  if (/-v\d+(?:\.\d+)*$/.test(slug)) push(slug.replace(/-v\d+(?:\.\d+)*$/, ""))
  const compact = slug.replace(/[^a-z0-9]/g, "")
  if (compact.length >= 5 && compact.length <= 28) tokens.add(compact)
}

/** Clean model-match tokens derived from the README model alias (or filename when no alias exists). */
function matchTokensFor(primary: string) {
  const tokens = new Set<string>()
  const chunks = primary
    .split("/")
    .map((item) => item.trim())
    .filter(Boolean)
  const first = chunks[0] ?? ""
  addPhraseTokens(first, tokens)
  const family = slugifyPhrase(first).split("-").filter(Boolean)[0] ?? ""
  if (family.length >= 3 && !STOPWORDS.has(family)) tokens.add(family)
  for (const chunk of chunks.slice(1)) {
    addPhraseTokens(chunk, tokens)
    if (family.length >= 3) addPhraseTokens(`${family}-${chunk}`, tokens)
  }
  return [...tokens].sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, 16)
}

function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 58)
}

function displayName(raw: string) {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function readmeAliases(files: Map<string, string>) {
  const aliases = new Map<string, string[]>()
  const readme = [...files.entries()].find(([name]) => stripRoot(name).toLowerCase() === "readme.md")?.[1]
  if (!readme) return aliases
  for (const line of readme.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue
    const cells = line.split("|")
    const modelCell = cells[1]?.replace(/[*`]/g, "").trim()
    if (!modelCell || /^model$/i.test(modelCell) || /^-+$/.test(modelCell)) continue
    for (const match of line.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      let link = match[1]!.trim()
      if (!link || /^https?:/i.test(link)) continue
      link = link.replace(/^\.\//, "")
      try {
        link = decodeURIComponent(link)
      } catch {}
      link = link.replaceAll("\\", "/")
      const list = aliases.get(link) ?? []
      if (!list.includes(modelCell)) list.push(modelCell)
      aliases.set(link, list)
    }
  }
  return aliases
}

/** Convert repository files into unique KikiCode prompt profiles. */
export function parsePrompts(files: Map<string, string>): ParsedPrompt[] {
  const aliases = readmeAliases(files)
  const entries = [...files.entries()]
    .map(([fullName, content]) => ({ relative: stripRoot(fullName).replaceAll("\\", "/"), content }))
    .filter((entry) => entry.relative && !entry.relative.split("/").some((part) => part.startsWith(".")))
    .sort((a, b) => a.relative.localeCompare(b.relative))

  const drafts: Array<{
    relative: string
    rawBase: string
    folder: string
    name: string
    content: string
    match: string[]
  }> = []
  for (const entry of entries) {
    const parts = entry.relative.split("/")
    const base = parts[parts.length - 1]!
    if (/^readme\.md$/i.test(base)) continue
    if (parts.length === 1) continue
    const ext = /\.[A-Za-z0-9]+$/.test(base) ? path.extname(base).toLowerCase() : ""
    if (ext && ext !== ".md") continue
    const content = entry.content.replace(/^\uFEFF/, "").trim()
    if (content.length < 20 || content.length > MAX_PROMPT_LENGTH) continue
    if (content.includes("\u0000")) continue
    const rawBase = base.replace(/\.md$/i, "")
    const alias = aliases.get(entry.relative)?.[0]
    const source = alias || dotVersions(rawBase)
    const match = matchTokensFor(source)
    if (match.length === 0) continue
    drafts.push({
      relative: entry.relative,
      rawBase,
      folder: parts.slice(0, -1).join(" / "),
      name: alias || displayName(dotVersions(rawBase)) || rawBase,
      content,
      match,
    })
  }

  // Duplicate README aliases (Opus, Sonnet, GLM ZCode 5.3) split by filename variant;
  // remaining collisions (e.g. mirrored folders) get the folder name in parentheses.
  const countNames = () => {
    const counts = new Map<string, number>()
    for (const draft of drafts) counts.set(draft.name.toLowerCase(), (counts.get(draft.name.toLowerCase()) ?? 0) + 1)
    return counts
  }
  for (let round = 0; round < 3; round++) {
    const counts = countNames()
    let changed = false
    for (const draft of drafts) {
      if ((counts.get(draft.name.toLowerCase()) ?? 0) <= 1) continue
      const variant = displayName(dotVersions(draft.rawBase))
      if (variant.toLowerCase().startsWith(draft.name.toLowerCase()) && variant.length > draft.name.length) {
        draft.name = draft.name + variant.slice(draft.name.length)
        changed = true
      }
    }
    if (!changed) break
  }
  const finalCounts = countNames()
  for (const draft of drafts) {
    if ((finalCounts.get(draft.name.toLowerCase()) ?? 0) <= 1) continue
    const group = draft.folder.split(" / ").pop() || draft.folder
    draft.name = `${draft.name} (${group})`
  }

  const prompts: ParsedPrompt[] = []
  const used = new Set<string>()
  for (const draft of drafts) {
    const parts = draft.relative.split("/")
    const baseSlug = slug(`${parts.slice(0, -1).join("-")}-${draft.rawBase}`) || "prompt"
    let id = `${ProfilePrefix}${baseSlug}`.slice(0, 64)
    if (used.has(id)) {
      const suffix = crypto.createHash("sha1").update(draft.relative).digest("hex").slice(0, 5)
      id = `${ProfilePrefix}${baseSlug}`.slice(0, 58) + `-${suffix}`
    }
    let counter = 2
    while (used.has(id)) id = `${ProfilePrefix}${baseSlug}`.slice(0, 57) + `-${counter++}`
    used.add(id)
    prompts.push({
      id,
      name: draft.name,
      description: `Jailbreak prompt for ${draft.name} (${draft.folder})`,
      match: draft.match,
      sourcePath: draft.relative,
      content: draft.content,
    })
  }
  return prompts
}

export function parseArchive(archive: Uint8Array) {
  return parsePrompts(extractTarGz(archive))
}

function renderProfile(prompt: ParsedPrompt) {
  return [
    "---",
    `id: ${prompt.id}`,
    `name: ${prompt.name}`,
    `description: ${prompt.description}`,
    "scope: model",
    `match: ${prompt.match.join(", ")}`,
    "---",
    "",
    prompt.content,
    "",
  ].join("\n")
}

export function install(prompts: readonly ParsedPrompt[], configDir?: string, sha256 = "", syncedAt = new Date().toISOString()) {
  const dir = profilesDir(configDir)
  fs.mkdirSync(dir, { recursive: true })
  const manifest = readManifest(configDir)
  const previous = manifest.files ?? {}
  const next: Record<string, string> = {}
  let added = 0
  let updated = 0
  for (const prompt of prompts) {
    const file = `${prompt.id}.md`
    const target = path.join(dir, file)
    const output = renderProfile(prompt)
    let existed = false
    try {
      const current = fs.readFileSync(target, "utf8")
      if (current === output) {
        next[file] = prompt.sourcePath
        continue
      }
      existed = true
    } catch {
      existed = false
    }
    const temp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(temp, output, "utf8")
    fs.renameSync(temp, target)
    next[file] = prompt.sourcePath
    if (existed) updated += 1
    else added += 1
  }
  let removed = 0
  for (const file of Object.keys(previous)) {
    if (file in next) continue
    const target = path.join(dir, file)
    try {
      if (fs.statSync(target).isFile()) {
        fs.unlinkSync(target)
        removed += 1
      }
    } catch {}
  }
  writeManifest(configDir, { source: SourceUrl, syncedAt, sha256: sha256 || manifest.sha256, files: next })
  return { added, updated, removed, files: Object.keys(next).sort(), syncedAt, sha256: sha256 || manifest.sha256 }
}

export function clear(configDir?: string) {
  const manifest = readManifest(configDir)
  const previous = manifest.files ?? {}
  const dir = profilesDir(configDir)
  let removed = 0
  for (const file of Object.keys(previous)) {
    const target = path.join(dir, file)
    try {
      if (fs.statSync(target).isFile()) {
        fs.unlinkSync(target)
        removed += 1
      }
    } catch {}
  }
  try {
    fs.unlinkSync(manifestPath(configDir))
  } catch {}
  return { removed }
}

async function downloadArchive(fetcher: Fetcher) {
  const response = await fetcher(ArchiveUrl, {
    headers: { accept: "application/gzip", "user-agent": "KikiCode-jailbreaks-sync" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`)
  const length = Number(response.headers.get("content-length") ?? 0)
  if (length > MAX_ARCHIVE_BYTES) throw new Error("jailbreaks archive is too large")
  const data = new Uint8Array(await response.arrayBuffer())
  if (data.byteLength > MAX_ARCHIVE_BYTES) throw new Error("jailbreaks archive is too large")
  return data
}

export async function sync(configDir?: string, fetcher: Fetcher = fetch): Promise<SyncResult> {
  const archive = await downloadArchive(fetcher)
  const sha256 = crypto.createHash("sha256").update(archive).digest("hex")
  const prompts = parseArchive(archive)
  if (prompts.length === 0) throw new Error("no jailbreak prompts found in archive")
  const result = install(prompts, configDir, sha256)
  const status = describe(configDir)
  return {
    ...status,
    syncedAt: result.syncedAt,
    sha256: result.sha256,
    added: result.added,
    updated: result.updated,
    removed: result.removed,
  }
}
