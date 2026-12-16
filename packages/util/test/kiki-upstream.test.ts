import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { KikiUpstream } from "../src/kiki-upstream.js"

describe("KikiUpstream", () => {
  test("defaults to on and persists the spoof switch", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-upstream-"))
    try {
      const store = KikiUpstream.makeStore(dir)
      expect(store.read()).toBe(true)
      store.set({ spoof: false })
      expect(store.read()).toBe(false)
      expect(JSON.parse(fs.readFileSync(store.file, "utf8"))).toEqual({ spoof: false })
      expect(store.set({ spoof: true })).toBe(true)
      expect(store.read()).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("validates upstream versions", () => {
    expect(KikiUpstream.setUpstreamVersion("2.5.1")).toBe(true)
    expect(KikiUpstream.setUpstreamVersion("not-a-version")).toBe(false)
  })
})
