import { spawn } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { app, shell } from "electron"
import { Effect } from "effect"
import {
  ApiBase,
  ChecksumsAsset,
  fetchLatestRelease,
  isNewerVersion,
  parseChecksums,
  pickDesktopAsset,
  releaseDetails,
  type ReleaseAsset,
  type ReleaseDetails,
  type Release,
} from "./github"
import type { Platform, UpdateTarget } from "./machine"

const RESTART_TIMEOUT_MS = 10_000

const DOWNLOAD_TIMEOUT_MS = 30 * 60_000

const API_TIMEOUT_MS = 20_000

function apiBase() {
  return process.env.KIKICODE_UPDATE_API?.trim() || ApiBase
}

type PendingUpdate = {
  readonly release: Release
  readonly asset: ReleaseAsset
  readonly target: Extract<UpdateTarget, { mode: "restart" }>
  installerPath?: string
}

function updateDir(version: string) {
  return path.join(app.getPath("userData"), "updates", version)
}

async function pruneUpdateDirs(keep: string) {
  const root = path.join(app.getPath("userData"), "updates")
  const entries = await fsp.readdir(root, { withFileTypes: true }).catch(() => [])
  await Promise.all(
    entries
      .filter((entry) => entry.name !== keep)
      .map((entry) => fsp.rm(path.join(root, entry.name), { recursive: true, force: true }).catch(() => undefined)),
  )
}

async function fileSha256(file: string) {
  return new Promise<string | undefined>((resolve, reject) => {
    const hash = crypto.createHash("sha256")
    const stream = fs.createReadStream(file)
    stream.on("data", (chunk) => hash.update(chunk))
    stream.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") resolve(undefined)
      else reject(error)
    })
    stream.on("end", () => resolve(hash.digest("hex")))
  })
}

async function downloadUpdate(url: string, file: string, version: string) {
  const response = await fetch(url, {
    headers: { accept: "application/octet-stream", "user-agent": `KikiCode/${version}` },
    redirect: "follow",
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  })

  if (!response.ok) throw new Error(`Update download failed with HTTP ${response.status}`)

  if (!response.body) throw new Error("Update download returned an empty response")
  const handle = await fsp.open(file, "w")

  try {
    const reader = response.body.getReader()

    for (;;) {
      const chunk = await reader.read()

      if (chunk.done) break
      await handle.write(chunk.value)
    }
  } finally {
    await handle.close()
  }
}

async function releaseChecksum(checksumUrl: string, assetName: string, version: string) {
  const response = await fetch(checksumUrl, {
    headers: { accept: "text/plain", "user-agent": `KikiCode/${version}` },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  })

  if (!response.ok) throw new Error(`Could not download ${ChecksumsAsset} (HTTP ${response.status})`)
  const checksums = parseChecksums(await response.text())
  const expected = checksums.get(assetName)

  if (!expected) throw new Error(`${ChecksumsAsset} has no entry for ${assetName}`)

  return expected
}

export const make = Effect.fn("Updater.platform")(function* (currentVersion: string) {
  let pending: PendingUpdate | undefined
  let details: ReleaseDetails | null = null
  let installOnQuit = false
  let installing = false

  // Install a verified update once the user quits, as the updater preference promises.
  const installOnQuitHandler = () => {
    if (installing || !installOnQuit) return
    const installer = pending?.installerPath

    if (!installer) return
    installing = true

    try {
      const child = spawn(installer, ["--updated", "/S", "/NCRC", "--force-run"], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      })

      child.once("error", () => {
        installing = false
      })
      child.unref()
    } catch {
      installing = false
    }
  }

  app.on("before-quit", installOnQuitHandler)

  const checkForUpdate = Effect.tryPromise({
    try: async (): Promise<UpdateTarget | undefined> => {
      const release = await fetchLatestRelease({
        apiBase: apiBase(),
        userAgent: `KikiCode/${currentVersion}`,
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      })

      if (!isNewerVersion(release.version, currentVersion)) {
        pending = undefined
        details = null

        return undefined
      }

      details = releaseDetails(release)
      const asset = pickDesktopAsset(release, process.platform, process.arch)

      if (!asset) {
        pending = undefined

        return { mode: "external", version: release.version, url: release.url }
      }

      const previous = pending
      pending = { release, asset, target: { mode: "restart", version: release.version } }

      // The last-minute check an install runs rediscovers the release that is already staged; keep its verified
      // installer so `installAndRestart` still finds it.
      if (
        previous?.installerPath &&
        previous.target.version === pending.target.version &&
        previous.asset.name === asset.name
      )
        pending.installerPath = previous.installerPath

      return pending.target
    },
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  })

  const stageUpdate = (): Effect.Effect<void, Error> =>
    Effect.tryPromise({
      try: async () => {
        const current = pending

        if (!current) throw new Error("No update is available to download")
        const checksumAsset = current.release.assets.find((asset) => asset.name === ChecksumsAsset)

        if (!checksumAsset) throw new Error(`Release ${current.target.version} has no ${ChecksumsAsset} file`)
        const expected = await releaseChecksum(checksumAsset.url, current.asset.name, current.target.version)
        const dir = updateDir(current.target.version)
        const installer = path.join(dir, current.asset.name)

        if ((await fileSha256(installer)) === expected) {
          current.installerPath = installer
          await pruneUpdateDirs(current.target.version)

          return
        }

        await fsp.mkdir(dir, { recursive: true })
        const part = `${installer}.part`

        try {
          await downloadUpdate(current.asset.url, part, current.target.version)
          const actual = await fileSha256(part)

          if (actual !== expected) throw new Error(`Checksum mismatch for ${current.asset.name}`)
          await fsp.rename(part, installer)
        } catch (error) {
          await fsp.rm(part, { force: true }).catch(() => undefined)
          throw error
        }

        current.installerPath = installer
        await pruneUpdateDirs(current.target.version)
      },
      catch: (error) => (error instanceof Error ? error : new Error(String(error))),
    })

  const installAndRestart: Effect.Effect<void, Error> = Effect.callback<void, Error>((resume) => {
    const installer = pending?.installerPath

    if (!installer) {
      resume(Effect.fail(new Error("No downloaded update is ready to install")))

      return
    }

    let settled = false
    const cleanup = () => app.removeListener("before-quit", started)

    const settle = (effect: Effect.Effect<void, Error>) => {
      if (settled) return
      settled = true
      cleanup()
      resume(effect)
    }

    const started = () => settle(Effect.void)

    const fail = (error: Error) => {
      installing = false
      settle(Effect.fail(error))
    }

    app.once("before-quit", started)

    try {
      installing = true

      const child = spawn(installer, ["--updated", "/S", "/NCRC", "--force-run"], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      })

      child.once("error", fail)
      child.unref()
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)))

      return
    }

    setImmediate(() => app.quit())

    return Effect.sync(cleanup)
  }).pipe(
    Effect.timeoutOrElse({
      duration: RESTART_TIMEOUT_MS,
      orElse: () => Effect.fail(new Error("Update restart did not start")),
    }),
  )

  const setInstallOnQuit = (enabled: boolean) => {
    installOnQuit = enabled
  }

  // The Windows installer can be disarmed until quit, so there is no pending macOS Squirrel state.
  const isPendingQuitInstall = () => false

  const externalInstall = (url: string) =>
    Effect.tryPromise({
      try: () => shell.openExternal(url),
      catch: (error) => (error instanceof Error ? error : new Error(String(error))),
    })

  return {
    checkForUpdate,
    stageUpdate,
    installAndRestart,
    externalInstall,
    setInstallOnQuit,
    isPendingQuitInstall,
    release: (): ReleaseDetails | null => details,
  } satisfies Platform & {
    readonly release: () => ReleaseDetails | null
    readonly setInstallOnQuit: (enabled: boolean) => void
    readonly isPendingQuitInstall: () => boolean
  }
})
