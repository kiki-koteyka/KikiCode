import { Option, Schema } from "effect"

/** GitHub repository that publishes KikiCode releases. */
export const Repository = "kiki-koteyka/KikiCode"

/** Public GitHub Releases API base for {@link Repository}. */
export const ApiBase = `https://api.github.com/repos/${Repository}`

/** Name of the checksum manifest uploaded with every release. */
export const ChecksumsAsset = "SHA256SUMS"

/** Release metadata that stays after GitHub's payload has been validated. */
export type ReleaseAsset = {
  readonly name: string
  readonly url: string
  readonly size: number
}

/** A published KikiCode release parsed from the GitHub Releases API. */
export type Release = {
  readonly tag: string
  readonly version: string
  readonly name: string
  readonly notes: string
  readonly url: string
  readonly publishedAt: string
  readonly draft: boolean
  readonly prerelease: boolean
  readonly assets: readonly ReleaseAsset[]
}

/** Changelog payload shown for an available update. */
export type ReleaseDetails = {
  readonly version: string
  readonly title: string
  readonly notes: string
  readonly url: string
}

/** Fetcher accepted by the release API helpers; injectable for tests. */
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

const AssetSchema = Schema.Struct({
  name: Schema.String,
  browser_download_url: Schema.String,
  size: Schema.optional(Schema.Number),
})

const ReleaseSchema = Schema.Struct({
  tag_name: Schema.String,
  name: Schema.optional(Schema.NullOr(Schema.String)),
  body: Schema.optional(Schema.NullOr(Schema.String)),
  html_url: Schema.optional(Schema.NullOr(Schema.String)),
  published_at: Schema.optional(Schema.NullOr(Schema.String)),
  draft: Schema.optional(Schema.Boolean),
  prerelease: Schema.optional(Schema.Boolean),
  assets: Schema.optional(Schema.Array(AssetSchema)),
})

const decodeReleases = Schema.decodeUnknownOption(Schema.Array(ReleaseSchema))

/** Strips a leading `v`/`V` from a release tag or version string. */
export function normalizeVersion(value: string) {
  const text = value.trim()

  return text.startsWith("v") || text.startsWith("V") ? text.slice(1) : text
}

type ParsedVersion = {
  readonly core: readonly [number, number, number]
  readonly prerelease: readonly string[]
}

function parseVersion(value: string): ParsedVersion | undefined {
  const [core, ...rest] = normalizeVersion(value).split("-")

  if (!core) return undefined
  const parts = core.split(".")

  if (parts.length !== 3) return undefined
  const numbers = parts.map((part) => (/^\d+$/.test(part) ? Number(part) : Number.NaN))

  if (numbers.some((part) => !Number.isFinite(part))) return undefined
  const prerelease = rest.join("-").split(".").filter(Boolean)

  return { core: [numbers[0]!, numbers[1]!, numbers[2]!], prerelease }
}

function comparePrerelease(left: readonly string[], right: readonly string[]) {
  const length = Math.max(left.length, right.length)

  for (let index = 0; index < length; index++) {
    const a = left[index]
    const b = right[index]

    if (a === undefined) return -1

    if (b === undefined) return 1

    if (a === b) continue
    const aNumeric = /^\d+$/.test(a)
    const bNumeric = /^\d+$/.test(b)

    if (aNumeric && bNumeric) return Number(a) < Number(b) ? -1 : 1

    if (aNumeric) return -1

    if (bNumeric) return 1

    return a < b ? -1 : 1
  }

  return 0
}

/** Standard semver ordering with KikiCode's `-kiki.N` prerelease labels. */
export function compareVersions(left: string, right: string) {
  const a = parseVersion(left)
  const b = parseVersion(right)

  if (!a || !b) return normalizeVersion(left).localeCompare(normalizeVersion(right))

  for (let index = 0; index < 3; index++) {
    if (a.core[index] !== b.core[index]) return a.core[index]! < b.core[index]! ? -1 : 1
  }

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0

  if (a.prerelease.length === 0) return 1

  if (b.prerelease.length === 0) return -1

  return comparePrerelease(a.prerelease, b.prerelease)
}

/** Whether `candidate` is a newer release than `current`. */
export function isNewerVersion(candidate: string, current: string) {
  return compareVersions(candidate, current) > 0
}

/** Installer asset name published for a Windows architecture. */
export function desktopAssetName(arch: string) {
  return `kikicode-desktop-win-${arch === "arm64" ? "arm64" : "x64"}.exe`
}

/** Finds the installer asset for the current desktop platform, if the release has one. */
export function pickDesktopAsset(release: Release, platform: string, arch: string) {
  if (platform !== "win32") return undefined
  const name = desktopAssetName(arch)

  return release.assets.find((asset) => asset.name === name)
}

/** Parses GNU (`hash  file`) and BSD (`SHA256 (file) = hash`) checksum manifests. */
export function parseChecksums(text: string) {
  const checksums = new Map<string, string>()

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()

    if (!line || line.startsWith("#")) continue
    const gnu = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line)

    if (gnu) {
      checksums.set(gnu[2]!.trim().replace(/^\.\//, ""), gnu[1]!.toLowerCase())
      continue
    }

    const bsd = /^SHA256\s*\((.+)\)\s*=\s*([0-9a-fA-F]{64})$/i.exec(line)

    if (bsd) checksums.set(bsd[1]!.trim().replace(/^\.\//, ""), bsd[2]!.toLowerCase())
  }

  return checksums
}

/** Turns a Markdown release body into readable plain text for dialogs. */
export function releaseNotesText(markdown: string | null | undefined) {
  if (!markdown) return ""

  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/^```[^\n]*$/gm, "")
    .replace(/^#{1,6}\s+(.+)$/gm, "$1")
    .replace(/^[-*]\s+/gm, "• ")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** Converts a parsed release into the changelog payload shown for updates. */
export function releaseDetails(release: Release): ReleaseDetails {
  return {
    version: release.version,
    title: release.name,
    notes: releaseNotesText(release.notes),
    url: release.url,
  }
}

function toRelease(raw: typeof ReleaseSchema.Type): Release | undefined {
  const tag = raw.tag_name.trim()
  const version = normalizeVersion(tag)

  if (!version) return undefined

  const url =
    raw.html_url?.trim() || `https://github.com/${Repository}/releases/tag/${encodeURIComponent(tag)}`

  return {
    tag,
    version,
    name: raw.name?.trim() || `KikiCode ${version}`,
    notes: raw.body ?? "",
    url,
    publishedAt: raw.published_at ?? "",
    draft: raw.draft === true,
    prerelease: raw.prerelease === true,
    assets: (raw.assets ?? []).map((asset) => ({
      name: asset.name,
      url: asset.browser_download_url,
      size: asset.size ?? 0,
    })),
  }
}

function releaseRequest(options: { readonly userAgent?: string; readonly signal?: AbortSignal }) {
  const headers = new Headers({ accept: "application/vnd.github+json" })

  if (options.userAgent) headers.set("user-agent", options.userAgent)

  return options.signal ? { headers, signal: options.signal } : { headers }
}

const ReleasesPerPage = 100

type ReleaseRequestOptions = {
  readonly apiBase?: string
  readonly fetcher?: Fetcher
  readonly signal?: AbortSignal
  readonly userAgent?: string
}

// GitHub's `/releases/latest` endpoint skips prereleases, and KikiCode versions (`0.1.0-kiki.N`) are semver
// prereleases. Read the published release list instead and let semver pick the newest one, prereleases included.
async function fetchReleaseList(options: ReleaseRequestOptions): Promise<readonly Release[]> {
  const fetcher: Fetcher = options.fetcher ?? ((input, init) => fetch(input, init))
  const base = (options.apiBase ?? ApiBase).replace(/\/+$/, "")
  const response = await fetcher(`${base}/releases?per_page=${ReleasesPerPage}`, releaseRequest(options))

  if (response.status === 404) return []

  if (!response.ok) throw new Error(`GitHub Releases returned HTTP ${response.status}`)
  const decoded = decodeReleases(await response.json())

  if (Option.isNone(decoded)) throw new Error("GitHub Releases payload is malformed")

  return decoded.value.map(toRelease).filter((release): release is Release => !!release && !release.draft)
}

/** Fetches the newest published release (prereleases included); rejects when none exist or the API fails. */
export async function fetchLatestRelease(options: ReleaseRequestOptions = {}): Promise<Release> {
  const releases = await fetchReleaseList(options)

  if (releases.length === 0) throw new Error("No published KikiCode releases yet")

  return releases.reduce((latest, release) => (compareVersions(release.version, latest.version) > 0 ? release : latest))
}

/** Fetches published releases (prereleases included), newest semver first. */
export async function fetchReleases(options: ReleaseRequestOptions = {}): Promise<readonly Release[]> {
  const releases = await fetchReleaseList(options)

  return [...releases].sort(
    (a, b) => compareVersions(b.version, a.version) || b.publishedAt.localeCompare(a.publishedAt),
  )
}
