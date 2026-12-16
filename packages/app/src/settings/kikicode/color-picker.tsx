import { For, Show, createEffect, createSignal, onCleanup, onMount } from "solid-js"
import { Portal } from "solid-js/web"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { TextInput } from "@opencode/ui/text-input"
import { KikiAppearanceColors } from "@opencode/util/kiki-appearance-colors"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsRow } from "@/settings/row"
import "./color-picker.css"

type Hsv = { h: number; s: number; v: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function hexToHsv(value: string): Hsv {
  const { r, g, b } = KikiAppearanceColors.hexToRgb(value)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let hue = 0
  if (delta !== 0) {
    if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) / 6
    else if (max === g) hue = ((b - r) / delta + 2) / 6
    else hue = ((r - g) / delta + 4) / 6
  }
  return {
    h: Math.round(hue * 360),
    s: max === 0 ? 0 : Math.round((delta / max) * 100),
    v: Math.round(max * 100),
  }
}

function hsvToHex({ h, s, v }: Hsv): string {
  const saturation = clamp(s, 0, 100) / 100
  const value = clamp(v, 0, 100) / 100
  const hue = ((((h % 360) + 360) % 360) / 60)
  const chroma = value * saturation
  const x = chroma * (1 - Math.abs((hue % 2) - 1))
  const m = value - chroma
  let rgb: [number, number, number]
  if (hue < 1) rgb = [chroma, x, 0]
  else if (hue < 2) rgb = [x, chroma, 0]
  else if (hue < 3) rgb = [0, chroma, x]
  else if (hue < 4) rgb = [0, x, chroma]
  else if (hue < 5) rgb = [x, 0, chroma]
  else rgb = [chroma, 0, x]
  const channel = (n: number) =>
    Math.round(clamp(n + m, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0")
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`
}

function contrastOn(hex: string) {
  return KikiAppearanceColors.contrastOn(hex)
}

function parseCssColor(value: string) {
  const match = value
    .trim()
    .match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)$/)
  if (!match) return ""
  const alpha = match[4]
  if (alpha !== undefined) {
    const a = alpha.endsWith("%") ? parseFloat(alpha) / 100 : parseFloat(alpha)
    if (!Number.isFinite(a) || a === 0) return ""
  }
  const channel = (raw: string) => {
    const parsed = parseFloat(raw)
    if (!Number.isFinite(parsed)) return "00"
    return Math.round(clamp(parsed, 0, 255))
      .toString(16)
      .padStart(2, "0")
  }
  return `#${channel(match[1]!)}${channel(match[2]!)}${channel(match[3]!)}`
}

// The color the user is looking at right now: the saved color when present,
// otherwise the active theme's computed background / accent token.
function visibleHex(kind: "background" | "accent", saved: string, fallback: string) {
  const normalized = KikiAppearanceColors.normalizeHex(saved)
  if (normalized) return normalized
  const base = KikiAppearanceColors.normalizeHex(fallback) || (kind === "background" ? "#080808" : "#3b5cf6")
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return base
  const style = getComputedStyle(document.documentElement)
  if (kind === "background") {
    const parsed = parseCssColor(style.backgroundColor)
    if (parsed) return parsed
  } else {
    const token = KikiAppearanceColors.normalizeHex(style.getPropertyValue("--v2-blue-600").trim())
    if (token) return token
  }
  return base
}

// Appearance color field. The row trigger matches an inline OpenCode Select:
// a live swatch, the current hex (or "Theme default") and a chevron. Clicking
// opens a floating HSV picker with a "Current" reference swatch, a large live
// preview card of the draft color, saturation/brightness pad, hue slider, hex
// input and presets. The draft previews live across the app via `onPreview`;
// Apply (or clicking outside) saves, Cancel / Escape / outside appearance
// controls revert.
export function ColorPickerField(props: {
  kind: "background" | "accent"
  value: string
  fallback: string
  /** The opposite active color, shown as an accent pill inside the preview card. */
  companion: string
  title: string
  description: string
  presets: readonly string[]
  busy: boolean
  onSave: (hex: string | null) => Promise<boolean>
  onPreview: (hex: string) => void
  onCancelPreview: () => void
}) {
  const language = useLanguage()
  const [open, setOpen] = createSignal(false)
  const [hsv, setHsv] = createSignal<Hsv>({ h: 0, s: 0, v: 0 })
  const [draft, setDraft] = createSignal("#000000")
  const [current, setCurrent] = createSignal("#000000")
  const [hexText, setHexText] = createSignal("#000000")
  const [hexError, setHexError] = createSignal<string>()
  const [changed, setChanged] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [position, setPosition] = createSignal({ left: 8, top: 8 })
  let triggerRef: HTMLButtonElement | undefined
  let popoverRef: HTMLDivElement | undefined
  let padRef: HTMLDivElement | undefined
  let hueRef: HTMLDivElement | undefined

  const place = () => {
    const rect = triggerRef?.getBoundingClientRect()
    if (!rect) return
    const width = popoverRef?.offsetWidth ?? 300
    const height = popoverRef?.offsetHeight ?? 424
    const margin = 8
    const gap = 6
    const left = clamp(rect.right - width, margin, Math.max(margin, window.innerWidth - width - margin))
    const below = rect.bottom + gap
    const preferredTop = below + height + margin <= window.innerHeight ? below : rect.top - height - gap
    const top = clamp(preferredTop, margin, Math.max(margin, window.innerHeight - height - margin))
    setPosition({ left, top })
  }

  createEffect(() => {
    if (!open()) return
    place()
    // The popover size is known after the first render; re-place on the next frame.
    const frame = requestAnimationFrame(() => place())
    const onResize = () => place()
    const onScroll = (event: Event) => {
      const target = event.target as Node | null
      if (target && popoverRef?.contains(target)) return
      place()
    }
    window.addEventListener("resize", onResize)
    document.addEventListener("scroll", onScroll, true)
    onCleanup(() => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", onResize)
      document.removeEventListener("scroll", onScroll, true)
    })
  })

  const applyDraft = (hex: string) => {
    setDraft(hex)
    setHexText(hex.toUpperCase())
    setHexError(undefined)
    setChanged(true)
    props.onPreview(hex)
  }

  const openPicker = () => {
    if (props.busy) return
    const base = visibleHex(props.kind, props.value, props.fallback)
    setHsv(hexToHsv(base))
    setDraft(base)
    setCurrent(base)
    setHexText(base.toUpperCase())
    setHexError(undefined)
    setChanged(false)
    setPosition({ left: 8, top: 8 })
    setOpen(true)
  }

  const cancel = () => {
    if (changed()) props.onCancelPreview()
    setHexError(undefined)
    setChanged(false)
    setOpen(false)
  }

  const commit = async () => {
    if (saving()) return
    if (hexError()) {
      cancel()
      return
    }
    if (!changed()) {
      setOpen(false)
      return
    }
    setSaving(true)
    const ok = await props.onSave(draft())
    setSaving(false)
    if (ok) {
      setChanged(false)
      setOpen(false)
      return
    }
    props.onCancelPreview()
    setChanged(false)
    setOpen(false)
  }

  const clear = async () => {
    if (props.busy || saving()) return
    if (changed()) {
      props.onCancelPreview()
      setChanged(false)
    }
    setHexError(undefined)
    setOpen(false)
    const ok = await props.onSave(null)
    if (!ok) props.onCancelPreview()
  }

  const updatePad = (clientX: number, clientY: number) => {
    const el = padRef
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const next = {
      h: hsv().h,
      s: clamp(((clientX - rect.left) / rect.width) * 100, 0, 100),
      v: clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100),
    }
    setHsv(next)
    applyDraft(hsvToHex(next))
  }

  const updateHue = (clientX: number) => {
    const el = hueRef
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (!rect.width) return
    const next = { ...hsv(), h: clamp(((clientX - rect.left) / rect.width) * 360, 0, 360) }
    setHsv(next)
    applyDraft(hsvToHex(next))
  }

  const onHexInput = (raw: string) => {
    setHexText(raw)
    const normalized = KikiAppearanceColors.normalizeHex(raw)
    if (!normalized) {
      setHexError(raw.trim() ? language.t("settings.kikicode.appearance.picker.invalid") : undefined)
      return
    }
    setHexError(undefined)
    setHsv(hexToHsv(normalized))
    setDraft(normalized)
    setChanged(true)
    props.onPreview(normalized)
  }

  const choosePreset = (hex: string) => {
    const normalized = KikiAppearanceColors.normalizeHex(hex) || hex
    setHsv(hexToHsv(normalized))
    applyDraft(normalized)
  }

  onMount(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!open()) return
      const target = event.target as Element | null
      if (target && (popoverRef?.contains(target) || triggerRef?.contains(target))) return
      // Clicking another appearance control (Clear, preset, the other trigger)
      // cancels the live preview so that control runs against the saved colors.
      if (target?.closest?.("[data-action^='settings-kikicode-appearance']")) {
        cancel()
        return
      }
      void commit()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!open() || event.key !== "Escape") return
      event.preventDefault()
      // Capture on window and stop the event here so Escape only closes the
      // picker instead of also triggering Settings' back/exit shortcut.
      event.stopImmediatePropagation()
      cancel()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    onCleanup(() => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
    })
  })

  const label = () => KikiAppearanceColors.normalizeHex(props.value)
  const chipColor = () => label() || KikiAppearanceColors.normalizeHex(props.fallback) || "#3b5cf6"
  const padLabel = () => language.t("settings.kikicode.appearance.picker.pad")
  const hueLabel = () => language.t("settings.kikicode.appearance.picker.hue")

  return (
    <>
      <SettingsRow title={props.title} description={props.description}>
        <div class="kik-color-control">
          <button
            ref={triggerRef}
            type="button"
            class="kik-color-trigger"
            data-action={`settings-kikicode-appearance-${props.kind}`}
            data-open={open() ? "" : undefined}
            aria-haspopup="dialog"
            aria-expanded={open()}
            aria-label={props.title}
            disabled={props.busy}
            onClick={() => (open() ? void commit() : openPicker())}
          >
            <span class="kik-color-swatch" style={{ "background-color": chipColor() }} aria-hidden="true" />
            <span class="kik-color-label" data-inherited={label() ? undefined : "true"}>
              {label() ? label().toUpperCase() : language.t("settings.kikicode.appearance.inherit")}
            </span>
            <Icon name="chevron-down" size="small" class="kik-color-chevron" />
          </button>
          <Show when={label()}>
            <Button variant="ghost-muted" size="small" disabled={props.busy || saving()} onClick={() => void clear()}>
              {language.t("settings.kikicode.appearance.clear")}
            </Button>
          </Show>
        </div>
      </SettingsRow>
      <Show when={open()}>
        <Portal>
          <div
            ref={popoverRef}
            class="kik-color-popover"
            role="dialog"
            aria-modal="false"
            aria-label={props.title}
            data-action={`settings-kikicode-appearance-${props.kind}-picker`}
            style={{ left: `${position().left}px`, top: `${position().top}px` }}
          >
            <div class="kik-color-header">
              <span class="kik-color-heading">{props.title}</span>
              <span class="kik-color-current" aria-label={language.t("settings.kikicode.appearance.picker.current")}>
                <span class="kik-color-current-label">
                  {language.t("settings.kikicode.appearance.picker.current")}
                </span>
                <span class="kik-color-current-chip" style={{ "background-color": current() }} aria-hidden="true" />
                <span class="kik-color-current-hex">{current().toUpperCase()}</span>
              </span>
            </div>
            <div
              class="kik-color-preview"
              style={{ "background-color": draft(), color: contrastOn(draft()) }}
              role="img"
              aria-label={`${language.t("settings.kikicode.appearance.picker.preview")} ${draft().toUpperCase()}`}
            >
              <div class="kik-color-preview-top">
                <span class="kik-color-preview-aa">Aa</span>
                <span class="kik-color-preview-hex">{draft().toUpperCase()}</span>
              </div>
              <div class="kik-color-preview-bottom">
                <span class="kik-color-preview-line kik-color-preview-line-long" aria-hidden="true" />
                <span class="kik-color-preview-line kik-color-preview-line-short" aria-hidden="true" />
                <span
                  class="kik-color-preview-pill"
                  style={{ "background-color": props.companion }}
                  aria-hidden="true"
                />
              </div>
            </div>
            <div
              ref={padRef}
              class="kik-color-pad"
              role="slider"
              tabindex="0"
              aria-label={padLabel()}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={Math.round(hsv().s)}
              aria-valuetext={`${Math.round(hsv().s)}% ${Math.round(hsv().v)}%`}
              style={{ "background-color": `hsl(${Math.round(hsv().h)} 100% 50%)` }}
              onPointerDown={(event) => {
                event.preventDefault()
                event.currentTarget.setPointerCapture(event.pointerId)
                updatePad(event.clientX, event.clientY)
              }}
              onPointerMove={(event) => {
                if (event.buttons === 0) return
                updatePad(event.clientX, event.clientY)
              }}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 10 : 2
                let next: Hsv | undefined
                if (event.key === "ArrowLeft") next = { ...hsv(), s: clamp(hsv().s - step, 0, 100) }
                else if (event.key === "ArrowRight") next = { ...hsv(), s: clamp(hsv().s + step, 0, 100) }
                else if (event.key === "ArrowUp") next = { ...hsv(), v: clamp(hsv().v + step, 0, 100) }
                else if (event.key === "ArrowDown") next = { ...hsv(), v: clamp(hsv().v - step, 0, 100) }
                if (!next) return
                event.preventDefault()
                setHsv(next)
                applyDraft(hsvToHex(next))
              }}
            >
              <span
                class="kik-color-pad-thumb"
                style={{
                  left: `clamp(8px, ${hsv().s}%, calc(100% - 8px))`,
                  top: `clamp(8px, ${100 - hsv().v}%, calc(100% - 8px))`,
                  "background-color": draft(),
                }}
                aria-hidden="true"
              />
            </div>
            <div
              ref={hueRef}
              class="kik-color-hue"
              role="slider"
              tabindex="0"
              aria-label={hueLabel()}
              aria-valuemin="0"
              aria-valuemax="360"
              aria-valuenow={Math.round(hsv().h)}
              onPointerDown={(event) => {
                event.preventDefault()
                event.currentTarget.setPointerCapture(event.pointerId)
                updateHue(event.clientX)
              }}
              onPointerMove={(event) => {
                if (event.buttons === 0) return
                updateHue(event.clientX)
              }}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 16 : 4
                let hue: number | undefined
                if (event.key === "ArrowLeft" || event.key === "ArrowDown") hue = clamp(hsv().h - step, 0, 360)
                else if (event.key === "ArrowRight" || event.key === "ArrowUp") hue = clamp(hsv().h + step, 0, 360)
                else if (event.key === "Home") hue = 0
                else if (event.key === "End") hue = 360
                if (hue === undefined) return
                event.preventDefault()
                const next = { ...hsv(), h: hue }
                setHsv(next)
                applyDraft(hsvToHex(next))
              }}
            >
              <span
                class="kik-color-hue-thumb"
                style={{
                  left: `clamp(8px, ${(hsv().h / 360) * 100}%, calc(100% - 8px))`,
                  "background-color": `hsl(${Math.round(hsv().h)} 100% 50%)`,
                }}
                aria-hidden="true"
              />
            </div>
            <div class="kik-color-hexrow">
              <TextInput
                data-action={`settings-kikicode-appearance-${props.kind}-hex`}
                class="kik-color-hex-input"
                value={hexText()}
                placeholder="#7C5CFF"
                appearance="small"
                invalid={hexError() !== undefined}
                onInput={(event) => onHexInput(event.currentTarget.value)}
                onBlur={() => {
                  if (KikiAppearanceColors.normalizeHex(hexText())) {
                    setHexText(draft().toUpperCase())
                    return
                  }
                  setHexText(draft().toUpperCase())
                  setHexError(undefined)
                }}
                spellcheck={false}
                autocomplete="off"
                aria-label={language.t("settings.kikicode.appearance.picker.hex")}
              />
              <Show when={hexError()}>
                {(message) => <span class="kik-color-error">{message()}</span>}
              </Show>
            </div>
            <div>
              <div class="kik-color-presets-label">{language.t("settings.kikicode.appearance.picker.presets")}</div>
              <div class="kik-color-presets">
                <For each={props.presets}>
                  {(preset) => (
                    <button
                      type="button"
                      class="kik-color-preset"
                      style={{ "background-color": preset }}
                      data-selected={
                        KikiAppearanceColors.normalizeHex(preset) === KikiAppearanceColors.normalizeHex(draft())
                          ? "true"
                          : undefined
                      }
                      title={preset.toUpperCase()}
                      aria-label={preset.toUpperCase()}
                      onClick={() => choosePreset(preset)}
                    />
                  )}
                </For>
              </div>
            </div>
            <div class="kik-color-footer">
              <Button variant="ghost-muted" size="small" disabled={saving()} onClick={cancel}>
                {language.t("settings.kikicode.appearance.picker.cancel")}
              </Button>
              <Button
                variant="neutral"
                size="small"
                disabled={saving() || hexError() !== undefined}
                onClick={() => void commit()}
              >
                {saving()
                  ? language.t("settings.kikicode.appearance.picker.applying")
                  : language.t("settings.kikicode.appearance.picker.apply")}
              </Button>
            </div>
          </div>
        </Portal>
      </Show>
    </>
  )
}
