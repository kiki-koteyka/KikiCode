export * as KikiAppearanceColors from "./kiki-appearance-colors.js"

// KikiCode appearance colors — pure, browser-safe.
//
// Everything that colors the app flows through the semantic `--v2-*` tokens in
// packages/ui (plus a handful of legacy v1 tokens still read by navigation and
// session surfaces). A custom background is expanded into a complete semantic
// palette derived from that color and its scheme (contrast-based light/dark):
// base/deep surfaces, stepped layers, text/icon hierarchy, borders, overlays,
// states and the legacy v1 aliases. A custom accent is expanded into the blue
// ramp and the accent-bearing semantic tokens (accent surfaces, text/icon
// accents, focus rings, info states, agent build color, accent-tinted hover
// overlays), plus component rules that tint primary/neutral buttons, selection
// and native controls. `css()` emits a `:root { … }` block that the app appends
// as the last style element, so it wins over the active theme for both light
// and dark schemes without touching theme files. This module has no Node
// imports and is bundled into the renderer; the file store lives in
// kiki-appearance.ts.

export type ColorScheme = "light" | "dark"
export type Appearance = { background?: string; accent?: string }

export type Preset = {
  id: string
  name: string
  description: string
  background: string
  accent: string
}

/** Presets are harmonious background/accent pairs; deep surfaces keep text legible. */
export const Presets: readonly Preset[] = [
  { id: "default", name: "Default", description: "OpenCode neutral theme colors", background: "", accent: "" },
  { id: "mint", name: "Mint", description: "Deep green background, teal accent", background: "#0e1a17", accent: "#2dd4bf" },
  { id: "amber", name: "Amber", description: "Warm espresso background, orange accent", background: "#1b1410", accent: "#fb923c" },
  { id: "forest", name: "Forest", description: "Deep green background, fresh green accent", background: "#101b15", accent: "#4ade80" },
  { id: "crimson", name: "Crimson", description: "Burgundy background, coral accent", background: "#1d0f14", accent: "#fb7185" },
  { id: "graphite", name: "Graphite", description: "Charcoal background, silver accent", background: "#131417", accent: "#d4d4d8" },
  { id: "ink", name: "Ink", description: "Black background, white accent", background: "#070708", accent: "#f4f4f5" },
  { id: "coffee", name: "Coffee", description: "Dark roast background, latte accent", background: "#1a1310", accent: "#d6b08a" },
  { id: "slate", name: "Slate", description: "Blue-grey background, steel accent", background: "#141b21", accent: "#94a3b8" },
  { id: "olive", name: "Olive", description: "Warm dark olive background, golden olive accent", background: "#1b190f", accent: "#c8b24e" },
  { id: "turquoise", name: "Turquoise", description: "Deep turquoise background, aqua accent", background: "#052022", accent: "#5eead4" },
  { id: "abyss", name: "Abyss", description: "Deep sea background, cyan accent", background: "#06121b", accent: "#22d3ee" },
  { id: "ruby", name: "Ruby", description: "Deep red background, ruby accent", background: "#220c15", accent: "#f43f5e" },
  { id: "velvet", name: "Velvet", description: "Dark velvet background, magenta accent", background: "#1b0f1f", accent: "#d946ef" },
  { id: "charcoal", name: "Charcoal", description: "Charcoal background, gold accent", background: "#18181b", accent: "#f59e0b" },
  { id: "paper", name: "Paper", description: "Warm paper background, violet accent", background: "#f6f4ef", accent: "#7c3aed" },
  { id: "porcelain", name: "Porcelain", description: "Clean white background, blue accent", background: "#f7f7f9", accent: "#2563eb" },
  { id: "mist", name: "Mist", description: "Cool mist background, teal accent", background: "#f0f7f6", accent: "#0f766e" },
  { id: "seafoam", name: "Seafoam", description: "Soft mint background, teal accent", background: "#edf9f4", accent: "#0d9488" },
  { id: "turquoise-light", name: "Turquoise Light", description: "Pale turquoise background, teal accent", background: "#e6fbf8", accent: "#0d8a8a" },
  { id: "lemon", name: "Lemon", description: "Soft lemon background, ochre accent", background: "#fefce8", accent: "#a16207" },
  { id: "stone", name: "Stone", description: "Neutral stone background, graphite accent", background: "#f2f2f3", accent: "#27272a" },
  { id: "cucumber", name: "Cucumber", description: "Fresh green background, leaf accent", background: "#f0f8ec", accent: "#15803d" },
  { id: "blossom", name: "Blossom", description: "Soft blossom background, rose accent", background: "#fdf2f8", accent: "#be185d" },
  { id: "lilac", name: "Lilac", description: "Pale lilac background, purple accent", background: "#f5f3ff", accent: "#6d28d9" },
  { id: "apricot", name: "Apricot", description: "Soft apricot background, terracotta accent", background: "#fff7ed", accent: "#ea580c" },
  { id: "ice", name: "Ice", description: "Icy white background, cyan accent", background: "#ecfeff", accent: "#0e7490" },
  { id: "arctic", name: "Arctic", description: "Arctic white background, teal accent", background: "#f0fdfa", accent: "#0891b2" },
  { id: "coral", name: "Coral", description: "Coral tint background, red accent", background: "#fff1f2", accent: "#e11d48" },
  { id: "amberlight", name: "Amberlight", description: "Warm amber background, gold accent", background: "#fffbeb", accent: "#d97706" },
]

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
const WHITE = "#ffffff"
const BLACK = "#000000"
const DARK_REFERENCE = "#101010"

export function normalizeHex(value: string | null | undefined): string {
  if (typeof value !== "string") return ""
  const trimmed = value.trim()
  if (!trimmed) return ""
  if (!HEX.test(trimmed)) return ""
  if (trimmed.length === 4) {
    return ("#" + trimmed[1]! + trimmed[1]! + trimmed[2]! + trimmed[2]! + trimmed[3]! + trimmed[3]!).toLowerCase()
  }
  return trimmed.toLowerCase()
}

export function isValidHex(value: string | null | undefined) {
  return normalizeHex(value) !== ""
}

type RGB = { r: number; g: number; b: number }
type HSL = { h: number; s: number; l: number }

export function hexToRgb(hex: string): RGB {
  const value = normalizeHex(hex) || "#000000"
  return {
    r: parseInt(value.slice(1, 3), 16) / 255,
    g: parseInt(value.slice(3, 5), 16) / 255,
    b: parseInt(value.slice(5, 7), 16) / 255,
  }
}

function rgbToHex({ r, g, b }: RGB): string {
  const channel = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0")
  return `#${channel(r)}${channel(g)}${channel(b)}`
}

function mixRaw(a: string, b: string, amount: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  if (amount <= 0) return rgbToHex(ca)
  if (amount >= 1) return rgbToHex(cb)
  return rgbToHex({
    r: ca.r + (cb.r - ca.r) * amount,
    g: ca.g + (cb.g - ca.g) * amount,
    b: ca.b + (cb.b - ca.b) * amount,
  })
}

/** Blend two hex colors in sRGB; `amount` 0 keeps `a`, 1 returns `b`. */
export function mix(a: string, b: string, amount: number): string {
  return mixRaw(normalizeHex(a) || BLACK, normalizeHex(b) || BLACK, amount)
}

function rgba(hex: string, amount: number): string {
  const normalized = normalizeHex(hex) || BLACK
  const alpha = Math.round(Math.min(1, Math.max(0, amount)) * 1000) / 1000
  return `rgba(${parseInt(normalized.slice(1, 3), 16)}, ${parseInt(normalized.slice(3, 5), 16)}, ${parseInt(
    normalized.slice(5, 7),
    16,
  )}, ${alpha})`
}

export function rgbToHsl({ r, g, b }: RGB): HSL {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return { h: h * 360, s, l }
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const hue = ((((h % 360) + 360) % 360) / 360)
  if (s === 0) return { r: l, g: l, b: l }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (t: number) => {
    const value = ((t % 1) + 1) % 1
    if (value < 1 / 6) return p + (q - p) * 6 * value
    if (value < 1 / 2) return q
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
    return p
  }
  return { r: channel(hue + 1 / 3), g: channel(hue), b: channel(hue - 1 / 3) }
}

export function colorToHex(hsl: HSL): string {
  return rgbToHex(hslToRgb({ h: hsl.h, s: Math.min(1, Math.max(0, hsl.s)), l: Math.min(0.985, Math.max(0.02, hsl.l)) }))
}

/** Perceived brightness (sRGB luma) of a hex color, 0..1. */
export function luma(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function linearChannel(value: number) {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
}

/** WCAG relative luminance, 0..1. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b)
}

/** WCAG contrast ratio between two hex colors, 1..21. */
export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(normalizeHex(a) || BLACK)
  const second = relativeLuminance(normalizeHex(b) || BLACK)
  const light = Math.max(first, second)
  const dark = Math.min(first, second)
  return (light + 0.05) / (dark + 0.05)
}

/** Readable foreground (black or white) on top of `hex`. */
export function contrastOn(hex: string): string {
  const normalized = normalizeHex(hex) || BLACK
  return contrastRatio(normalized, WHITE) >= contrastRatio(normalized, BLACK) ? WHITE : BLACK
}

/**
 * Palette scheme a background color implies: pick whichever of black/white
 * text has more contrast (threshold at relative luminance ~0.179) so mid-tone
 * colors like bright violet get the readable light scheme instead of white
 * text on a bright surface.
 */
export function schemeForBackground(hex: string): ColorScheme {
  const normalized = normalizeHex(hex)
  if (!normalized) return "dark"
  return relativeLuminance(normalized) > 0.179 ? "light" : "dark"
}

function ensureContrast(fg: string, bg: string, ratio: number, towardWhite: boolean) {
  let value = normalizeHex(fg) || (towardWhite ? BLACK : WHITE)
  const target = towardWhite ? WHITE : BLACK
  for (let step = 0; step < 12 && contrastRatio(value, bg) < ratio; step++) {
    value = mixRaw(value, target, 0.14)
  }
  return value
}

const GREY_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200] as const

/**
 * Legacy tinted neutral ramp kept for callers/tests and for theme tokens that
 * still reference `--v2-grey-*` directly. The semantic palette emitted by
 * `css()` no longer derives surfaces and text from this ramp.
 */
export function greyRamp(background: string): Record<string, string> {
  const hex = normalizeHex(background)
  if (!hex) return {}
  const base = rgbToHsl(hexToRgb(hex))
  const scheme = schemeForBackground(hex)
  // Keep the tint noticeable but not garish: cap saturation and fade it slightly toward the extremes.
  const sat = Math.min(base.s, scheme === "dark" ? 0.55 : 0.45)
  const targets: Record<number, { l: number }> =
    scheme === "dark"
      ? {
          50: { l: 0.965 },
          100: { l: 0.9 },
          200: { l: 0.8 },
          300: { l: 0.68 },
          400: { l: 0.56 },
          500: { l: 0.44 },
          600: { l: 0.32 },
          700: { l: 0.22 },
          800: { l: 0.15 },
          900: { l: 0.11 },
          1000: { l: base.l },
          1100: { l: Math.max(0.025, base.l - 0.035) },
          1200: { l: Math.max(0.015, base.l - 0.06) },
        }
      : {
          50: { l: 0.995 },
          100: { l: base.l },
          200: { l: Math.max(0.5, base.l - 0.035) },
          300: { l: Math.max(0.45, base.l - 0.07) },
          400: { l: Math.max(0.4, base.l - 0.12) },
          500: { l: Math.max(0.34, base.l - 0.22) },
          600: { l: Math.max(0.28, base.l - 0.36) },
          700: { l: Math.max(0.22, base.l - 0.48) },
          800: { l: Math.max(0.18, base.l - 0.58) },
          900: { l: Math.max(0.14, base.l - 0.66) },
          1000: { l: Math.max(0.11, base.l - 0.74) },
          1100: { l: Math.max(0.085, base.l - 0.8) },
          1200: { l: Math.max(0.06, base.l - 0.86) },
        }
  const ramp: Record<string, string> = {}
  for (const step of GREY_STEPS) {
    const target = targets[step]!
    // Fade saturation toward the light/dark extremes so pure tints do not look neon.
    const distance = Math.abs(target.l - base.l)
    const s = sat * Math.max(0.25, 1 - distance * 0.9)
    ramp[`--v2-grey-${step}`] = colorToHex({ h: base.h, s, l: target.l })
  }
  // Keep the chosen color exact on its anchor step rather than the HSL round trip.
  ramp[scheme === "dark" ? "--v2-grey-1000" : "--v2-grey-100"] = hex
  return ramp
}

const ACCENT_STEPS: Array<[number, number]> = [
  [100, 0.37],
  [200, 0.32],
  [300, 0.25],
  [400, 0.17],
  [500, 0.09],
  [600, 0],
  [700, -0.08],
  [800, -0.12],
  [900, -0.17],
  [1000, -0.22],
  [1100, -0.27],
  [1200, -0.42],
]

/** Accent ramp: blue-600 is the chosen accent, lighter/darker steps derived around it. */
export function accentRamp(accent: string): Record<string, string> {
  const hex = normalizeHex(accent)
  if (!hex) return {}
  const base = rgbToHsl(hexToRgb(hex))
  const ramp: Record<string, string> = {}
  for (const [step, offset] of ACCENT_STEPS) {
    const l = Math.min(0.985, Math.max(0.06, base.l + offset))
    // Pull saturation back a little at the extreme light end so pale steps stay readable tints.
    const s = l > 0.85 ? base.s * Math.max(0.45, 1 - (l - 0.85) * 2.2) : base.s
    ramp[`--v2-blue-${step}`] = colorToHex({ h: base.h, s, l })
  }
  // Keep the chosen accent exact on the interactive step rather than the HSL round trip.
  ramp["--v2-blue-600"] = hex
  return ramp
}

/**
 * Accent-bearing semantic tokens. Works on top of any background/theme: the
 * accent shows up on switches/checkboxes/radios (bg-accent), links and code
 * paths (text-accent), focus rings, info states, active indicators, agent
 * builds, and accent-tinted hover/pressed overlays used by every ghost button
 * and menu row.
 */
function accentTokens(accent: string, scheme: ColorScheme): Record<string, string> {
  const base = accent
  const dark = scheme === "dark"
  const onAccent = contrastOn(base)
  const textAccent = dark
    ? ensureContrast(mix(base, WHITE, 0.24), DARK_REFERENCE, 4.5, true)
    : ensureContrast(base, WHITE, 5, false)
  const textAccentHover = dark ? mix(textAccent, WHITE, 0.16) : mix(textAccent, BLACK, 0.14)
  const focus = dark ? ensureContrast(mix(base, WHITE, 0.14), DARK_REFERENCE, 3, true) : ensureContrast(base, WHITE, 3, false)
  const infoBg = dark ? mix(base, BLACK, 0.72) : mix(base, WHITE, 0.86)
  const infoFg = dark
    ? ensureContrast(mix(base, WHITE, 0.28), DARK_REFERENCE, 4.5, true)
    : ensureContrast(base, WHITE, 5, false)
  const infoBorder = dark ? mix(base, BLACK, 0.36) : mix(base, WHITE, 0.62)
  const buildSolid = dark ? mix(base, WHITE, 0.3) : ensureContrast(base, WHITE, 5, false)
  return {
    ...accentRamp(base),
    "kik-accent": base,
    "kik-on-accent": onAccent,
    "kik-accent-hover": mix(base, onAccent, 0.14),
    "kik-accent-pressed": mix(base, onAccent, 0.26),
    "v2-background-bg-accent": base,
    "v2-text-text-accent": textAccent,
    "v2-text-text-accent-hover": textAccentHover,
    "v2-text-text-code-accent": textAccent,
    "v2-text-text-code-path": textAccent,
    "v2-icon-icon-accent": textAccent,
    "v2-icon-icon-accent-hover": textAccentHover,
    "v2-border-border-focus": focus,
    "v2-state-bg-info": infoBg,
    "v2-state-fg-info": infoFg,
    "v2-state-border-info": infoBorder,
    "v2-agent-build-solid": buildSolid,
    "v2-agent-build-border": rgba(base, 0.2),
    "v2-agent-build-background": rgba(base, 0.05),
    "v2-overlay-simple-overlay-hover": rgba(base, dark ? 0.09 : 0.07),
    "v2-overlay-simple-overlay-pressed": rgba(base, dark ? 0.14 : 0.12),
    "v2-overlay-simple-overlay-contrast-hover": rgba(onAccent, 0.18),
    "v2-overlay-simple-overlay-contrast-pressed": rgba(onAccent, 0.28),
  }
}

/**
 * Complete semantic palette derived from the chosen background: surfaces mix
 * the background toward white (dark scheme) or black (light scheme), text and
 * icons fade from the foreground toward the background, and borders/overlays
 * follow the scheme. Legacy v1 aliases are emitted too so navigation and
 * session surfaces that still read them stay coherent when a custom
 * background forces a different scheme than the active OpenCode theme.
 */
function backgroundTokens(background: string, scheme: ColorScheme): Record<string, string> {
  const bg = background
  const dark = scheme === "dark"
  const layer01 = dark ? mix(bg, WHITE, 0.055) : mix(bg, BLACK, 0.025)
  const layer02 = dark ? mix(bg, WHITE, 0.095) : mix(bg, BLACK, 0.05)
  const layer03 = dark ? mix(bg, WHITE, 0.135) : mix(bg, BLACK, 0.075)
  const layer04 = dark ? mix(bg, WHITE, 0.18) : mix(bg, BLACK, 0.11)
  const deep = dark ? mix(bg, BLACK, 0.35) : mix(bg, BLACK, 0.03)
  const textBase = dark ? mix(bg, WHITE, 0.92) : mix(bg, BLACK, 0.9)
  const textMuted = dark ? mix(bg, WHITE, 0.68) : mix(bg, BLACK, 0.64)
  const textFaint = dark ? mix(bg, WHITE, 0.5) : mix(bg, BLACK, 0.48)
  const textWeaker = dark ? mix(bg, WHITE, 0.36) : mix(bg, BLACK, 0.36)
  const textInverse = dark ? bg : mix(bg, WHITE, 0.95)
  const textContrast = mix(bg, WHITE, 0.95)
  const iconBase = dark ? mix(bg, WHITE, 0.8) : mix(bg, BLACK, 0.74)
  const iconMuted = dark ? mix(bg, WHITE, 0.5) : mix(bg, BLACK, 0.48)
  const iconFaint = dark ? mix(bg, WHITE, 0.36) : mix(bg, BLACK, 0.36)
  const iconInverse = dark ? bg : mix(bg, WHITE, 0.95)
  const iconContrast = mix(bg, WHITE, 0.92)
  const inverseBg = dark ? mix(bg, WHITE, 0.9) : mix(bg, BLACK, 0.88)
  const contrastBg = dark ? mix(bg, WHITE, 0.4) : mix(bg, BLACK, 0.88)
  const iconButtonContrastBg = dark ? mix(bg, WHITE, 0.8) : mix(bg, BLACK, 0.88)
  const buttonNeutral = dark ? "rgba(255, 255, 255, 0.07)" : mix(bg, WHITE, 0.65)
  const borderInverse = dark ? mix(bg, WHITE, 0.86) : mix(bg, BLACK, 0.82)
  const borderMuted = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.08)"
  const borderBase = dark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.1)"
  const borderStrong = dark ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.2)"
  const overlayHover = dark ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 0, 0, 0.04)"
  const overlayPressed = dark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.08)"
  const overlayContrastHover = dark ? "rgba(0, 0, 0, 0.24)" : "rgba(255, 255, 255, 0.12)"
  const overlayContrastPressed = dark ? "rgba(0, 0, 0, 0.4)" : "rgba(255, 255, 255, 0.24)"
  const syntax = dark ? 400 : 800
  return {
    ...greyRamp(bg),
    "v2-background-bg-base": bg,
    "v2-background-bg-deep": deep,
    "v2-background-bg-layer-01": layer01,
    "v2-background-bg-layer-02": layer02,
    "v2-background-bg-layer-03": layer03,
    "v2-background-bg-layer-04": layer04,
    "v2-background-bg-inverse": inverseBg,
    "v2-background-bg-contrast": contrastBg,
    "v2-background-bg-icon-button-contrast": iconButtonContrastBg,
    "v2-background-bg-button-neutral": buttonNeutral,
    "v2-text-text-base": textBase,
    "v2-text-text-muted": textMuted,
    "v2-text-text-faint": textFaint,
    "v2-text-text-inverse": textInverse,
    "v2-text-text-contrast": textContrast,
    "v2-icon-icon-base": iconBase,
    "v2-icon-icon-muted": iconMuted,
    "v2-icon-icon-faint": iconFaint,
    "v2-icon-icon-inverse": iconInverse,
    "v2-icon-icon-contrast": iconContrast,
    "v2-border-border-muted": borderMuted,
    "v2-border-border-base": borderBase,
    "v2-border-border-strong": borderStrong,
    "v2-border-border-inverse": borderInverse,
    "v2-overlay-simple-overlay-hover": overlayHover,
    "v2-overlay-simple-overlay-pressed": overlayPressed,
    "v2-overlay-simple-overlay-contrast-hover": overlayContrastHover,
    "v2-overlay-simple-overlay-contrast-pressed": overlayContrastPressed,
    "v2-overlay-simple-overlay-scrim": dark ? "rgba(0, 0, 0, 0.5)" : "rgba(0, 0, 0, 0.25)",
    "v2-overlay-gradient-depth-overlay-depth-top": "#ffffffff",
    "v2-overlay-gradient-depth-overlay-depth-bot": "#ffffff00",
    "v2-state-bg-success": `var(--v2-green-${dark ? 1200 : 100})`,
    "v2-state-fg-success": `var(--v2-green-${dark ? 500 : 800})`,
    "v2-state-border-success": `var(--v2-green-${dark ? 900 : 300})`,
    "v2-state-bg-warning": `var(--v2-yellow-${dark ? 1200 : 100})`,
    "v2-state-fg-warning": `var(--v2-yellow-${dark ? 500 : 800})`,
    "v2-state-border-warning": `var(--v2-yellow-${dark ? 900 : 300})`,
    "v2-state-bg-danger": `var(--v2-red-${dark ? 1200 : 100})`,
    "v2-state-fg-danger": `var(--v2-red-${dark ? 500 : 800})`,
    "v2-state-border-danger": `var(--v2-red-${dark ? 900 : 300})`,
    "v2-state-bg-info": `var(--v2-blue-${dark ? 1200 : 200})`,
    "v2-state-fg-info": `var(--v2-blue-${dark ? 500 : 800})`,
    "v2-state-border-info": `var(--v2-blue-${dark ? 900 : 300})`,
    "v2-agent-plan-solid": `var(--v2-pink-${syntax})`,
    "v2-agent-plan-border": dark ? "rgba(247, 153, 198, 0.2)" : "rgba(200, 61, 139, 0.2)",
    "v2-agent-plan-background": dark ? "rgba(170, 53, 118, 0.05)" : "rgba(253, 236, 243, 0.1)",
    "v2-agent-build-solid": `var(--v2-blue-${dark ? 300 : 800})`,
    "v2-agent-build-border": dark ? "rgba(162, 188, 255, 0.2)" : "rgba(44, 71, 200, 0.1)",
    "v2-agent-build-background": dark ? "rgba(38, 63, 169, 0.05)" : "rgba(236, 241, 254, 0.1)",
    "v2-agent-explore-solid": `var(--v2-yellow-${dark ? 300 : 900})`,
    "v2-agent-explore-border": dark ? "rgba(243, 218, 155, 0.2)" : "rgba(203, 159, 52, 0.2)",
    "v2-agent-explore-background": dark ? "rgba(172, 136, 51, 0.05)" : "rgba(254, 250, 236, 0.1)",
    "v2-agent-review-solid": `var(--v2-green-${dark ? 300 : 800})`,
    "v2-agent-writer-solid": `var(--v2-purple-${dark ? 400 : 700})`,
    "v2-illustration-illustration-layer-01": dark ? "var(--v2-grey-900)" : "var(--v2-grey-300)",
    "v2-illustration-illustration-layer-02": dark ? "var(--v2-grey-800)" : "var(--v2-grey-400)",
    "v2-illustration-illustration-layer-03": dark ? "var(--v2-grey-700)" : "var(--v2-grey-500)",
    // Legacy v1 aliases still read by navigation/session surfaces.
    "background-base": bg,
    "background-weak": dark ? layer01 : deep,
    "background-strong": bg,
    "background-stronger": layer01,
    "surface-base": layer01,
    "surface-weak": layer02,
    "surface-strong": layer03,
    "base": layer02,
    "text-strong": textBase,
    "text-base": textMuted,
    "text-weak": textFaint,
    "text-weaker": textWeaker,
    "icon-base": iconMuted,
    "icon-strong-base": iconBase,
    "icon-weak-base": iconFaint,
    "border-base": borderBase,
    "border-weak-base": borderMuted,
    "border-strong-base": borderStrong,
    "input-text-base": textBase,
    "input-placeholder": textFaint,
    "surface-raised-base": layer01,
    "surface-raised-base-hover": layer02,
    "surface-base-hover": overlayHover,
    "syntax-comment": "var(--v2-text-text-muted)",
    "syntax-keyword": `var(--v2-pink-${syntax})`,
    "syntax-string": `var(--v2-green-${syntax})`,
    "syntax-primitive": `var(--v2-pink-${syntax})`,
    "syntax-property": `var(--v2-orange-${syntax})`,
    "syntax-type": `var(--v2-purple-${syntax})`,
    "syntax-constant": dark ? "#93e9f6" : "#007b80",
    "syntax-critical": `var(--v2-red-${syntax})`,
    "syntax-diff-add": "var(--v2-state-fg-success)",
    "syntax-diff-delete": "var(--v2-state-fg-danger)",
    "syntax-diff-unknown": dark ? "#edb2f1" : "#a753ae",
    "text-diff-add-base": "var(--v2-state-fg-success)",
    "text-diff-delete-base": "var(--v2-state-fg-danger)",
  }
}

function accentComponentCss(accent: string, scheme: ColorScheme): string {
  const onAccent = contrastOn(accent)
  const hoverOverlay = rgba(onAccent, 0.16)
  const pressedOverlay = rgba(onAccent, 0.28)
  const surface = `:is(
  [data-component="button-v2"][data-variant="neutral"],
  [data-component="button-v2"][data-variant="contrast"],
  [data-component="button-v2"][data-variant="submit"],
  [data-component="icon-button-v2"][data-variant="contrast"],
  [data-component="icon-button-v2"][data-variant="submit"]
)`
  const highlight = "linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0) 100%)"
  return `
${surface} {
  background-color: var(--kik-accent);
  background-image: ${highlight};
  color: var(--kik-on-accent);
  text-shadow: none;
}
${surface} [data-slot="icon-svg"] {
  color: currentColor;
}
${surface}:is(:hover, [data-state="hover"]):not(:disabled) {
  background-color: var(--kik-accent-hover);
  background-image: linear-gradient(90deg, ${hoverOverlay} 0%, ${hoverOverlay} 100%), ${highlight};
}
${surface}:is(:active, [data-state="pressed"]):not(:disabled) {
  background-color: var(--kik-accent-pressed);
  background-image: linear-gradient(90deg, ${pressedOverlay} 0%, ${pressedOverlay} 100%), ${highlight};
}
::selection {
  background-color: ${rgba(accent, 0.32)};
}
.settings-nav-groups [data-slot="tabs-v2-trigger-wrapper"]:has([data-selected]) {
  background: color-mix(in srgb, var(--kik-accent) 18%, var(--v2-background-bg-layer-03, transparent));
}
:root {
  accent-color: var(--kik-accent);
}
`
}

/**
 * CSS override block for the active appearance; empty string when nothing is
 * customized. `extra` adds semantic variables (e.g. legacy token remaps) on top
 * of the generated palette. `scheme` is used for accent-only overrides: the
 * app passes the active theme scheme so accent semantics (text/focus contrast)
 * match the surface they sit on. When a background is set its own scheme is
 * derived from its contrast.
 */
export function css(settings: Appearance, extra?: Record<string, string>, scheme?: ColorScheme): string {
  const background = normalizeHex(settings.background)
  const accent = normalizeHex(settings.accent)
  if (!background && !accent) return ""
  const resolved: ColorScheme = background ? schemeForBackground(background) : scheme ?? "light"
  const vars: Record<string, string> = {}
  if (background) Object.assign(vars, backgroundTokens(background, resolved))
  if (accent) Object.assign(vars, accentTokens(accent, resolved))
  if (extra) Object.assign(vars, extra)
  if (background) vars["color-scheme"] = resolved
  const lines = Object.entries(vars).map(([key, value]) => {
    const name = key.startsWith("--") || key === "color-scheme" ? key : `--${key}`
    return `  ${name}: ${value};`
  })
  let output = `:root {\n${lines.join("\n")}\n}`
  if (accent) output += "\n" + accentComponentCss(accent, resolved)
  return output
}

/** Deep background color for the document element / meta theme-color when a background is set. */
export function pageBackground(settings: Appearance): string | undefined {
  const background = normalizeHex(settings.background)
  if (!background) return undefined
  return backgroundTokens(background, schemeForBackground(background))["v2-background-bg-deep"]
}
