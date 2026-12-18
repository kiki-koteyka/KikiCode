import { describe, expect, test } from "bun:test"
import {
  ApiBase,
  compareVersions,
  fetchLatestRelease,
  fetchReleases,
  isNewerVersion,
  normalizeVersion,
  parseChecksums,
  pickDesktopAsset,
  releaseDetails,
  releaseNotesText,
  type Fetcher,
  type Release,
} from "./github"

const release: Release = {
  tag: "v0.1.0-kiki.34",
  version: "0.1.0-kiki.34",
  name: "KikiCode 0.1.0-kiki.34",
  notes: "## Changes\n\n- Updater\n- Fixes",
  url: "https://github.com/kiki-koteyka/KikiCode/releases/tag/v0.1.0-kiki.34",
  publishedAt: "2026-12-16T18:00:00Z",
  draft: false,
  prerelease: false,
  assets: [
    { name: "kikicode-desktop-win-x64.exe", url: "https://example.test/x64.exe", size: 100 },
    { name: "kikicode-desktop-win-arm64.exe", url: "https://example.test/arm64.exe", size: 100 },
    { name: "SHA256SUMS", url: "https://example.test/SHA256SUMS", size: 10 },
  ],
}

describe("kiki updater github releases", () => {
  test("orders KikiCode and semver versions", () => {
    expect(normalizeVersion(" v0.1.0-kiki.34 ")).toBe("0.1.0-kiki.34")
    expect(isNewerVersion("0.1.0-kiki.34", "0.1.0-kiki.33")).toBe(true)
    expect(isNewerVersion("0.1.0-kiki.33", "0.1.0-kiki.33")).toBe(false)
    expect(isNewerVersion("0.1.0-kiki.32", "0.1.0-kiki.33")).toBe(false)
    expect(isNewerVersion("0.2.0-kiki.1", "0.1.0-kiki.99")).toBe(true)
    expect(compareVersions("0.1.0", "0.1.0-kiki.33")).toBe(1)
    expect(compareVersions("0.1.0-kiki.10", "0.1.0-kiki.9")).toBe(1)
    expect(compareVersions("v0.1.0-kiki.33", "0.1.0-kiki.33")).toBe(0)
  })

  test("picks the native Windows installer asset", () => {
    expect(pickDesktopAsset(release, "win32", "x64")?.name).toBe("kikicode-desktop-win-x64.exe")
    expect(pickDesktopAsset(release, "win32", "arm64")?.name).toBe("kikicode-desktop-win-arm64.exe")
    expect(pickDesktopAsset(release, "darwin", "arm64")).toBeUndefined()
    expect(pickDesktopAsset({ ...release, assets: [] }, "win32", "x64")).toBeUndefined()
  })

  test("parses GNU and BSD checksum manifests", () => {
    const sums = parseChecksums(
      [
        `${"A".repeat(64)}  kikicode-desktop-win-x64.exe`,
        `${"b".repeat(64)} *./kikicode-cli-win-x64.zip`,
        `SHA256 (kikicode-desktop-win-arm64.exe) = ${"c".repeat(64)}`,
        "not a checksum line",
      ].join("\n"),
    )

    expect(sums.get("kikicode-desktop-win-x64.exe")).toBe("a".repeat(64))
    expect(sums.get("kikicode-cli-win-x64.zip")).toBe("b".repeat(64))
    expect(sums.get("kikicode-desktop-win-arm64.exe")).toBe("c".repeat(64))
    expect(sums.size).toBe(3)
  })

  test("turns Markdown release notes into readable plain text", () => {
    const text = releaseNotesText(
      "## Highlights\n\n- **Updater** from [Releases](https://example.test)\n- `SHA256SUMS` check\n\n\n\nDone",
    )

    expect(text).toBe("Highlights\n\n• Updater from Releases (https://example.test)\n• SHA256SUMS check\n\nDone")
    expect(releaseNotesText(null)).toBe("")
    expect(releaseDetails(release)).toEqual({
      version: "0.1.0-kiki.34",
      title: "KikiCode 0.1.0-kiki.34",
      notes: "## Changes\n\n- Updater\n- Fixes",
      url: release.url,
    })
  })

  test("fetches published releases including prereleases through an injected fetcher", async () => {
    const requests: Array<{ url: string; accept?: string; agent?: string }> = []

    const payload = {
      tag_name: "v0.1.0-kiki.34",
      name: "KikiCode 0.1.0-kiki.34",
      body: "- Updater",
      html_url: release.url,
      published_at: release.publishedAt,
      assets: release.assets.map((asset) => ({
        name: asset.name,
        browser_download_url: asset.url,
        size: asset.size,
      })),
    }

    const older = { ...payload, tag_name: "v0.0.9-kiki.1", published_at: "2026-11-01T00:00:00Z" }
    const draft = { ...payload, tag_name: "v0.1.0-kiki.35", draft: true }
    const prerelease = { ...payload, tag_name: "v0.1.1-kiki.1", prerelease: true, name: "KikiCode 0.1.1-kiki.1" }

    const fetcher: Fetcher = async (input, init) => {
      const headers = new Headers(init?.headers)
      requests.push({ url: input, accept: headers.get("accept") ?? undefined, agent: headers.get("user-agent") ?? undefined })

      // Deliberately not semver-ordered: the updater must pick and sort by version itself, and drafts stay hidden.
      return new Response(JSON.stringify([older, payload, draft, prerelease]), { status: 200 })
    }

    const latest = await fetchLatestRelease({ apiBase: "https://api.test/repo/", fetcher, userAgent: "KikiCode/0.1.0-kiki.33" })
    expect(latest.version).toBe("0.1.1-kiki.1")
    expect(latest.assets[0]?.url).toBe("https://example.test/x64.exe")
    const list = await fetchReleases({ fetcher })
    expect(list.map((item) => item.version)).toEqual(["0.1.1-kiki.1", "0.1.0-kiki.34", "0.0.9-kiki.1"])
    expect(requests[0]).toEqual({
      url: "https://api.test/repo/releases?per_page=100",
      accept: "application/vnd.github+json",
      agent: "KikiCode/0.1.0-kiki.33",
    })
    expect(requests[1]).toEqual({
      url: `${ApiBase}/releases?per_page=100`,
      accept: "application/vnd.github+json",
      agent: undefined,
    })
  })

  test("reports missing releases and malformed payloads", async () => {
    const missing: Fetcher = async () => new Response("{}", { status: 404 })
    await expect(fetchLatestRelease({ fetcher: missing }).catch((error: Error) => error.message)).resolves.toBe(
      "No published KikiCode releases yet",
    )
    await expect(fetchReleases({ fetcher: missing })).resolves.toEqual([])
    const empty: Fetcher = async () => new Response("[]", { status: 200 })
    await expect(fetchLatestRelease({ fetcher: empty }).catch((error: Error) => error.message)).resolves.toBe(
      "No published KikiCode releases yet",
    )
    const serverError: Fetcher = async () => new Response("{}", { status: 500 })
    await expect(fetchLatestRelease({ fetcher: serverError }).catch((error: Error) => error.message)).resolves.toBe(
      "GitHub Releases returned HTTP 500",
    )
    const malformed: Fetcher = async () => new Response(JSON.stringify({ tag_name: 42 }), { status: 200 })
    await expect(fetchLatestRelease({ fetcher: malformed }).catch((error: Error) => error.message)).resolves.toBe(
      "GitHub Releases payload is malformed",
    )
  })
})
