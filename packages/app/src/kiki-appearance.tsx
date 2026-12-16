import { createEffect, createSignal, onCleanup, onMount } from "solid-js"
import { KikiAppearanceColors, type Appearance, type ColorScheme } from "@opencode/util/kiki-appearance-colors"
import { createKikiRetry, useKikiApi } from "@/kiki-api"

// KikiCode appearance runtime.
//
// Reads the saved background/accent colors from the sidecar (`/_kiki/appearance`)
// and applies them as a late `:root { … }` style element overriding the neutral
// and accent ramps of the active theme. A custom background picks the palette
// scheme from its own brightness; because the active theme's own `#oc-theme`
// block bakes the semantic/foreground token mapping for *its* scheme, the
// override also emits the chosen scheme's semantic and foreground tokens, so a
// light background under a dark theme really becomes a light surface with dark
// text (and the other way around). Nothing is written into theme files; the
// Settings → KikiCode page updates the shared signal directly for instant
// preview without waiting for a refetch.

const STYLE_ID = "kiki-appearance-overrides"
const CACHE_CSS = "kiki.appearance.css"
const CACHE_SCHEME = "kiki.appearance.scheme"
const CACHE_PAGE = "kiki.appearance.page"

const [appearance, setAppearance] = createSignal<Appearance>({})
// False until the app has an authoritative appearance (saved server state or a
// settings edit). Before that, the preload copy (if any) keeps painting the
// cached theme; applying the empty initial signal would wipe it and cause a
// default-theme flash if the startup fetch is slow or fails.
const [ready, setReady] = createSignal(false)

export { appearance as kikiAppearance }

export function setKikiAppearance(next: Appearance) {
  setAppearance({
    background: KikiAppearanceColors.normalizeHex(next.background),
    accent: KikiAppearanceColors.normalizeHex(next.accent),
  })
  setReady(true)
}

function readStorage(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function clearCache() {
  try {
    localStorage.removeItem(CACHE_CSS)
    localStorage.removeItem(CACHE_SCHEME)
    localStorage.removeItem(CACHE_PAGE)
  } catch {
    // Storage may be unavailable; the DOM state alone is enough.
  }
}

// The scheme the active theme would show without a custom background, derived
// the same way the theme context/preload do.
function themeScheme(): ColorScheme {
  const stored = readStorage("opencode-color-scheme")
  if (stored === "light" || stored === "dark") return stored
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function activeScheme(): ColorScheme {
  const value = document.documentElement.dataset.colorScheme
  return value === "light" || value === "dark" ? value : themeScheme()
}

export function applyKikiAppearance(settings: Appearance) {
  if (typeof document === "undefined") return
  const root = document.documentElement
  const background = KikiAppearanceColors.normalizeHex(settings.background)
  const accent = KikiAppearanceColors.normalizeHex(settings.accent)
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null

  const ensureStyle = (css: string) => {
    if (!style) {
      style = document.createElement("style")
      style.id = STYLE_ID
    }
    if (style.textContent !== css) style.textContent = css
    // Always last in <head>: wins over the theme's `#oc-theme` block for both schemes.
    document.head.appendChild(style)
    // The preload copy was only needed for first paint; now that the live
    // override is in place, drop it so a later reset cannot leave stale CSS.
    document.getElementById("kiki-appearance-preload")?.remove()
  }

  if (background) {
    const scheme = KikiAppearanceColors.schemeForBackground(background)
    // The full semantic palette (surfaces, text, icons, borders, overlays, v1
    // aliases) comes from the background + scheme; accent tokens and button
    // rules are layered on top when an accent is chosen.
    const css = KikiAppearanceColors.css({ background, accent }, undefined, scheme)
    const page = KikiAppearanceColors.pageBackground({ background })
    ensureStyle(css)
    root.dataset.kikiAppearance = "1"
    if (root.dataset.colorScheme !== scheme) root.dataset.colorScheme = scheme
    if (page) {
      root.style.backgroundColor = page
      const meta = document.querySelector('meta[name="theme-color"]')
      if (meta) meta.setAttribute("content", page)
    }
    try {
      localStorage.setItem(CACHE_CSS, css)
      localStorage.setItem(CACHE_SCHEME, scheme)
      if (page) localStorage.setItem(CACHE_PAGE, page)
      else localStorage.removeItem(CACHE_PAGE)
    } catch {
      // Private mode / quota: skip the preload cache.
    }
    return
  }

  // No custom background: drop every forced background/scheme artifact even when
  // an accent-only override keeps the style element alive.
  if (root.dataset.kikiAppearance === "1") {
    delete root.dataset.kikiAppearance
    const scheme = themeScheme()
    if (root.dataset.colorScheme !== scheme) root.dataset.colorScheme = scheme
    root.style.backgroundColor = scheme === "dark" ? "#080808" : "#fafafa"
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute("content", scheme === "dark" ? "#080808" : "#fafafa")
  }

  const scheme = activeScheme()
  const css = accent ? KikiAppearanceColors.css({ accent }, undefined, scheme) : ""
  if (!css) {
    style?.remove()
    document.getElementById("kiki-appearance-preload")?.remove()
    clearCache()
    return
  }
  ensureStyle(css)
  try {
    localStorage.setItem(CACHE_CSS, css)
    localStorage.removeItem(CACHE_SCHEME)
    localStorage.removeItem(CACHE_PAGE)
  } catch {
    // Storage may be unavailable; the style element alone is enough.
  }
}

export function KikiAppearanceApplier() {
  const api = useKikiApi()
  const loader = createKikiRetry()
  let observer: MutationObserver | undefined
  let lastKey = ""

  const refresh = async () => {
    const url = api.endpoint("/_kiki/appearance")
    if (!url) return false
    try {
      const response = await fetch(url, { headers: api.headers() })
      if (!response.ok) return false
      const body = (await response.json()) as { ok?: boolean; background?: string; accent?: string }
      if (!body.ok) return false
      setKikiAppearance({ background: body.background, accent: body.accent })
      return true
    } catch {
      return false
    }
  }

  const onWake = () => {
    if (document.visibilityState === "visible") loader.retry(refresh)
  }

  createEffect(() => {
    const key = api.key()
    if (!key || key === lastKey) return
    lastKey = key
    loader.start(refresh)
  })

  createEffect(() => {
    if (!ready()) return
    applyKikiAppearance(appearance())
  })

  onMount(() => {
    observer = new MutationObserver(() => {
      if (ready()) applyKikiAppearance(appearance())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme", "data-theme"] })
    document.addEventListener("visibilitychange", onWake)
    window.addEventListener("online", onWake)
  })

  onCleanup(() => {
    observer?.disconnect()
    loader.dispose()
    document.removeEventListener("visibilitychange", onWake)
    window.removeEventListener("online", onWake)
  })

  return null
}
