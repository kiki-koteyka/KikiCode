import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { stageCli } from "./cli-stage"

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "kikicode-cli-stage-"))
  const source = path.join(root, "resources", "opencode-cli.exe")
  const destination = path.join(root, "userData", "cli", "0.1.0-kiki.34-x64", "opencode-cli.exe")

  return { root, source, destination }
}

describe("stageCli", () => {
  test("stages a bundled CLI once and reuses a matching copy", async () => {
    const { root, source, destination } = fixture()

    try {
      const bytes = "kikicode-cli-v1"
      writeCopy(source, bytes)

      await expect(stageCli({ source, destination })).resolves.toBe("staged")
      expect(readFileSync(destination, "utf8")).toBe(bytes)
      expect(existsSync(`${destination}.source.json`)).toBe(true)

      await expect(stageCli({ source, destination })).resolves.toBe("reused")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("replaces a corrupted copy even when its size is unchanged", async () => {
    const { root, source, destination } = fixture()

    try {
      const bytes = "kikicode-cli-v1"
      writeCopy(source, bytes)
      await stageCli({ source, destination })
      writeFileSync(destination, "kikicode-cli-X1")

      await expect(stageCli({ source, destination })).resolves.toBe("staged")
      expect(readFileSync(destination, "utf8")).toBe(bytes)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("replaces a legacy staged copy that has no stamp", async () => {
    const { root, source, destination } = fixture()

    try {
      const bytes = "kikicode-cli-v1"
      writeCopy(source, bytes)
      await stageCli({ source, destination })
      rmSync(`${destination}.source.json`)

      await expect(stageCli({ source, destination })).resolves.toBe("staged")
      expect(readFileSync(destination, "utf8")).toBe(bytes)
      expect(existsSync(`${destination}.source.json`)).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("restages when the bundled source changed under the same version", async () => {
    const { root, source, destination } = fixture()

    try {
      writeCopy(source, "kikicode-cli-v1")
      await stageCli({ source, destination })
      const before = statSync(destination).size
      const mtime = statSync(source).mtime
      writeFileSync(source, "kikicode-cli-v2")
      utimesSync(source, mtime, new Date(mtime.getTime() + 1000))

      await expect(stageCli({ source, destination })).resolves.toBe("staged")
      expect(statSync(destination).size).toBe(before)
      expect(readFileSync(destination, "utf8")).toBe("kikicode-cli-v2")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

function writeCopy(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}
