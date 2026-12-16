import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { KikiAppearance } from "../src/kiki-appearance.js"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("kiki appearance colors", () => {
  test("hex normalization and scheme detection", () => {
    expect(KikiAppearance.normalizeHex("#ABC")).toBe("#aabbcc")
    expect(KikiAppearance.normalizeHex("red")).toBe("")
    expect(KikiAppearance.schemeForBackground("#1a1235")).toBe("dark")
    expect(KikiAppearance.schemeForBackground("#f1e8ff")).toBe("light")
  })

  test("dark background generates a dark neutral ramp anchored on the color", () => {
    const ramp = KikiAppearance.greyRamp("#1a1235")
    expect(Object.keys(ramp).length).toBe(13)
    expect(ramp["--v2-grey-1000"]).toBe("#1a1235")
    expect(KikiAppearance.luma(ramp["--v2-grey-1100"]!)).toBeLessThan(KikiAppearance.luma(ramp["--v2-grey-1000"]!))
    expect(KikiAppearance.luma(ramp["--v2-grey-200"]!)).toBeGreaterThan(KikiAppearance.luma(ramp["--v2-grey-1000"]!))
    expect(KikiAppearance.css({ background: "#1a1235" })).toContain("--v2-grey-1000: #1a1235;")
  })

  test("light background generates a light ramp with dark text steps", () => {
    const ramp = KikiAppearance.greyRamp("#f1e8ff")
    expect(ramp["--v2-grey-100"]).toBe("#f1e8ff")
    expect(KikiAppearance.luma(ramp["--v2-grey-1100"]!)).toBeLessThan(KikiAppearance.luma(ramp["--v2-grey-100"]!))
    expect(KikiAppearance.schemeForBackground("#f1e8ff")).toBe("light")
  })

  test("accent ramp keeps blue-600 as the accent and spans light to dark", () => {
    const ramp = KikiAppearance.accentRamp("#a855f7")
    expect(ramp["--v2-blue-600"]).toBe("#a855f7")
    expect(KikiAppearance.luma(ramp["--v2-blue-300"]!)).toBeGreaterThan(KikiAppearance.luma(ramp["--v2-blue-700"]!))
    expect(KikiAppearance.luma(ramp["--v2-blue-1200"]!)).toBeLessThan(KikiAppearance.luma(ramp["--v2-blue-900"]!))
    expect(KikiAppearance.css({ accent: "#a855f7" })).toContain("--v2-blue-600: #a855f7;")
    expect(KikiAppearance.accentRamp("#123456")["--v2-blue-600"]).toBe("#123456")
  })

  test("css carries the palette scheme and extra semantic variables", () => {
    const css = KikiAppearance.css(
      { background: "#101522" },
      { "v2-background-bg-base": "var(--v2-grey-1000)", "v2-text-text-contrast": "var(--v2-grey-100)" },
    )
    expect(css).toContain("color-scheme: dark;")
    expect(css).toContain("--v2-background-bg-base: var(--v2-grey-1000);")
    expect(css).toContain("--v2-text-text-contrast: var(--v2-grey-100);")
  })

  test("background palette derives coherent surfaces and text from contrast", () => {
    expect(KikiAppearance.schemeForBackground("#7c5cff")).toBe("light")
    const value = (css: string, key: string) => css.match(new RegExp(`  --${key}: ([^;]+);`))?.[1]
    const dark = KikiAppearance.css({ background: "#141126" })
    expect(dark).toContain("color-scheme: dark;")
    expect(value(dark, "v2-background-bg-base")).toBe("#141126")
    expect(value(dark, "background-base")).toBe("#141126")
    const darkLayer1 = value(dark, "v2-background-bg-layer-01")!
    expect(KikiAppearance.luma(darkLayer1)).toBeGreaterThan(KikiAppearance.luma("#141126"))
    expect(KikiAppearance.contrastRatio(value(dark, "v2-text-text-base")!, "#141126")).toBeGreaterThan(7)
    expect(KikiAppearance.contrastRatio(value(dark, "v2-text-text-muted")!, "#141126")).toBeGreaterThan(4.5)
    const light = KikiAppearance.css({ background: "#f6f4ef" })
    expect(light).toContain("color-scheme: light;")
    expect(value(light, "v2-background-bg-base")).toBe("#f6f4ef")
    expect(value(light, "background-base")).toBe("#f6f4ef")
    expect(KikiAppearance.contrastRatio(value(light, "v2-text-text-muted")!, "#f6f4ef")).toBeGreaterThan(4.5)
    const page = KikiAppearance.pageBackground({ background: "#f6f4ef" })!
    expect(page).toMatch(/^#[0-9a-f]{6}$/)
    expect(KikiAppearance.luma(page)).toBeLessThan(KikiAppearance.luma("#f6f4ef"))
    expect(KikiAppearance.pageBackground({})).toBeUndefined()
  })

  test("accent overrides semantic tokens, overlays and button component rules", () => {
    const css = KikiAppearance.css({ accent: "#ff3b30" }, undefined, "light")
    expect(css).toContain("--kik-accent: #ff3b30;")
    expect(css).toContain(`--kik-on-accent: ${KikiAppearance.contrastOn("#ff3b30")};`)
    expect(css).toContain("--v2-background-bg-accent: #ff3b30;")
    expect(css).toMatch(/--v2-text-text-accent: #[0-9a-f]{6};/)
    expect(css).toContain('[data-component="button-v2"][data-variant="neutral"]')
    expect(css).toContain("::selection")
    expect(css).toContain("rgba(255, 59, 48, 0.07)")
    const dark = KikiAppearance.css({ accent: "#ff3b30" }, undefined, "dark")
    expect(dark).toContain("rgba(255, 59, 48, 0.09)")
  })

  test("empty appearance yields no CSS, presets and store persist", () => {
    expect(KikiAppearance.css({})).toBe("")
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-appearance-"))
    dirs.push(dir)
    const store = KikiAppearance.makeStore(path.join(dir, "config"))
    expect(store.describe().background).toBe("")
    store.set({ preset: "ruby" })
    expect(store.describe().background).toBe("#220c15")
    expect(store.describe().accent).toBe("#f43f5e")
    expect(store.describe().scheme).toBe("dark")
    store.set({ preset: "paper" })
    expect(store.describe().background).toBe("#f6f4ef")
    expect(store.describe().accent).toBe("#7c3aed")
    expect(store.describe().scheme).toBe("light")
    store.set({ preset: "ruby" })
    store.set({ background: "#101522" })
    expect(store.describe().background).toBe("#101522")
    expect(store.describe().accent).toBe("#f43f5e")
    store.set({ accent: null })
    expect(store.describe().accent).toBe("")
    store.set({ reset: true })
    expect(store.describe().background).toBe("")
    expect(() => store.set({ background: "purple" })).toThrow("invalid background color")
    expect(() => store.set({ preset: "nope" })).toThrow("unknown appearance preset")
  })
})
