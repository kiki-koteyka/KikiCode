import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { chmod, copyFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { Option, Schema } from "effect"

// The stage cache is keyed by version and architecture, so a rebuild of the same version (or a partial copy
// left by an interrupted launch) must not be trusted just because the destination exists. The stamp records the
// bundled source file's size/mtime and the copied binary's SHA-256; a staged file is reused only while both match.
const StampSchema = Schema.Struct({
  size: Schema.Number,
  mtimeMs: Schema.Number,
  sha256: Schema.String,
})

const decodeStamp = Schema.decodeUnknownOption(Schema.fromJsonString(StampSchema))

export async function stageCli(input: {
  readonly source: string
  readonly destination: string
}): Promise<"reused" | "staged"> {
  if (await reusable(input.source, input.destination)) return "reused"

  const temp = `${input.destination}.tmp`
  const stamp = stampPath(input.destination)
  const tempStamp = `${stamp}.tmp`
  await mkdir(path.dirname(input.destination), { recursive: true })
  await rm(temp, { force: true })
  await rm(tempStamp, { force: true })
  await rm(input.destination, { force: true })
  await rm(stamp, { force: true })

  try {
    await copyFile(input.source, temp)

    if (process.platform !== "win32") await chmod(temp, 0o755)
    await rename(temp, input.destination)
    const info = await stat(input.source)
    const next = { size: info.size, mtimeMs: info.mtimeMs, sha256: await sha256(input.destination) }
    await writeFile(tempStamp, JSON.stringify(next))
    await rename(tempStamp, stamp)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    await rm(tempStamp, { force: true }).catch(() => undefined)
    throw error
  }

  return "staged"
}

function stampPath(destination: string) {
  return `${destination}.source.json`
}

async function reusable(source: string, destination: string) {
  const raw = await readFile(stampPath(destination), "utf8").catch(() => undefined)

  if (!raw) return false
  const decoded = decodeStamp(raw)

  if (Option.isNone(decoded)) return false

  const sourceInfo = await stat(source).catch(() => undefined)
  const destinationInfo = await stat(destination).catch(() => undefined)
  const stamp = decoded.value

  if (!sourceInfo || !destinationInfo) return false

  if (sourceInfo.size !== stamp.size || sourceInfo.mtimeMs !== stamp.mtimeMs) return false

  if (destinationInfo.size !== stamp.size) return false

  const actual = await sha256(destination).catch(() => undefined)

  return actual === stamp.sha256
}

async function sha256(file: string) {
  const hash = createHash("sha256")

  for await (const chunk of createReadStream(file)) hash.update(chunk)

  return hash.digest("hex")
}
