import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { Portal } from "solid-js/web"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Select } from "@opencode/ui/select"
import { Tooltip } from "@opencode/ui/tooltip"
import { showToast } from "@opencode/ui/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand } from "@/shell/commands/command"
import { createKikiRetry, kikiPromptEnabled, setKikiPromptEnabled, useKikiApi } from "@/kiki-api"
import "./kiki-prompt-toggle.css"

type ProfileInfo = {
  id: string
  name: string
  description: string
  scope: "universal" | "model"
  match: readonly string[]
  builtin: boolean
  origin: string
  length: number
}

type PromptInfo = {
  enabled: boolean
  global: string
  model: string
  resolved: string
  profiles: ProfileInfo[]
  globalProfile: ProfileInfo
  modelProfile?: ProfileInfo
  modelMatch?: "exact" | "nearest"
  text: string
  statePath: string
  profilesDir: string
}

export type KikiPromptToggleProps = {
  model?: () => { providerID?: string; modelID?: string } | undefined
}

type PromptPatch = { enabled?: boolean; global?: string; model?: string }

type PromptResponse = PromptInfo & { ok?: boolean }

type PromptPatchResponse = { ok?: boolean; error?: string; enabled?: boolean }

function modelModeKey(model: string) {
  if (model === "auto") return "composer.kikicode.autoJb.modelMode.auto"

  if (model === "none") return "composer.kikicode.autoJb.modelMode.none"

  return "composer.kikicode.autoJb.modelMode.manual"
}

// Composer control for the KikiCode prompt switch (Auto JB) and its compact
// settings card. The card edits the same `/_kiki/prompt` state as Settings →
// KikiCode, the CLI and the TUI: one global profile plus one model profile
// (auto by provider/model, none, or a manual profile id).
export function KikiPromptToggle(props: KikiPromptToggleProps) {
  const language = useLanguage()
  const api = useKikiApi()
  const command = useCommand()
  const [data, setData] = createSignal<PromptInfo>()
  const [open, setOpen] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [position, setPosition] = createSignal({ left: 0, bottom: 0, width: 360 })
  let root: HTMLDivElement | undefined
  let card: HTMLDivElement | undefined
  let chevron: HTMLButtonElement | undefined
  let placed = ""
  const loader = createKikiRetry()

  const updatePosition = () => {
    if (!root) return
    const rect = root.getBoundingClientRect()
    const width = Math.min(360, window.innerWidth - 28)
    // The card is 360px wide and stays centered on the Auto JB control until a
    // 12px viewport inset clamps it. Rounding to halves stops subpixel churn.
    const left = Math.round(Math.min(window.innerWidth - 12 - width, Math.max(12, rect.left + rect.width / 2 - width / 2)) * 2) / 2
    const bottom = Math.round((window.innerHeight - rect.top + 10) * 2) / 2
    const key = `${left}|${bottom}|${width}`

    if (key === placed) return
    placed = key
    setPosition({ left, bottom, width })
  }

  // The composer toolbar can still shift while the card is open (sidebar
  // loading, window resize, zoom), so follow the control until it closes.
  createEffect(() => {
    if (!open()) return

    let frame = 0

    const track = () => {
      updatePosition()
      frame = requestAnimationFrame(track)
    }

    updatePosition()
    frame = requestAnimationFrame(track)
    onCleanup(() => cancelAnimationFrame(frame))
  })

  const enabled = () => kikiPromptEnabled() ?? data()?.enabled ?? false

  const modelKey = () => {
    const model = props.model?.()

    if (!model) return ""

    return `${model.providerID ?? ""}/${model.modelID ?? ""}`
  }

  const load = async (): Promise<boolean> => {
    const base = api.endpoint("/_kiki/prompt")

    if (!base) return false
    const url = new URL(base.toString())
    const model = props.model?.()

    if (model?.providerID) url.searchParams.set("provider", model.providerID)

    if (model?.modelID) url.searchParams.set("model", model.modelID)

    try {
      const response = await fetch(url, { headers: api.headers() })

      if (!response.ok) return false
      // SAFETY: the local KikiCode sidecar returns the prompt state JSON; `ok` is checked below.
      const body = (await response.json()) as PromptResponse

      if (body.ok === false) return false
      setData(body)
      setKikiPromptEnabled(body.enabled)

      return true
    } catch {
      return false
    }
  }

  let lastKey = ""
  createEffect(() => {
    const key = api.key()
    const currentModel = modelKey()
    const full = `${key}|${currentModel}`

    if (!key || full === lastKey) return
    lastKey = full
    loader.start(load)
  })

  onMount(() => {
    const onWake = () => {
      if (document.visibilityState === "visible") loader.retry(load)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!open()) return

      if (!(event.target instanceof Node)) return

      if (root?.contains(event.target) || card?.contains(event.target)) return

      // A profile select's menu is portaled outside the card; interacting with it keeps the card open.
      if (event.target instanceof Element && event.target.closest('[data-slot="select-v2-content"]')) return

      setOpen(false)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !open()) return

      // Escape first closes the open profile select menu; the next Escape closes the card.
      if (document.querySelector('[data-slot="select-v2-content"]')) return

      event.preventDefault()
      setOpen(false)
      chevron?.focus()
    }

    document.addEventListener("visibilitychange", onWake)
    window.addEventListener("online", onWake)
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    onCleanup(() => {
      loader.dispose()
      document.removeEventListener("visibilitychange", onWake)
      window.removeEventListener("online", onWake)
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    })
  })

  const patch = async (value: PromptPatch) => {
    const url = api.endpoint("/_kiki/prompt")

    if (!url || busy()) return
    setBusy(true)

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: api.headers(true),
        body: JSON.stringify(value),
      })

      // SAFETY: both success and error responses come from the local `/_kiki/prompt` handler.
      const body = (await response.json().catch(() => ({}))) as PromptPatchResponse

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)

      if (body.enabled !== undefined) setKikiPromptEnabled(body.enabled)
      await load()
    } catch (cause) {
      showToast({
        variant: "error",
        title: language.t("composer.kikicode.autoJb.failed"),
        description: cause instanceof Error ? cause.message : String(cause),
      })
    } finally {
      setBusy(false)
    }
  }

  const toggleEnabled = () => {
    if (!data() || busy()) return
    void patch({ enabled: !enabled() })
  }

  const toggleMenu = () => {
    if (open()) {
      setOpen(false)

      return
    }

    updatePosition()
    setOpen(true)
    void load()
  }

  const profileName = (body: PromptInfo, id: string) =>
    body.profiles.find((profile) => profile.id === id)?.name ?? id

  const modelOptions = (body: PromptInfo) => [
    { id: "auto", name: language.t("composer.kikicode.autoJb.model.auto") },
    { id: "none", name: language.t("composer.kikicode.autoJb.model.none") },
    ...body.profiles.map((profile) => ({ id: profile.id, name: profile.name })),
  ]

  const modelItems = createMemo(() => {
    const body = data()

    return body ? modelOptions(body) : []
  })

  const modelDescription = (body: PromptInfo) => {
    const current = props.model?.()?.modelID

    if (body.model === "none") return language.t("composer.kikicode.autoJb.model.noneDesc")

    if (body.model === "auto") {
      if (!current) return language.t("composer.kikicode.autoJb.model.auto")
      const match = body.modelProfile

      if (!match) return language.t("composer.kikicode.autoJb.model.autoNone", { model: current })

      return language.t(
        body.modelMatch === "nearest"
          ? "composer.kikicode.autoJb.model.autoNearest"
          : "composer.kikicode.autoJb.model.autoMatch",
        { model: current, profile: match.name },
      )
    }

    return language.t("composer.kikicode.autoJb.model.manual", { profile: profileName(body, body.model) })
  }

  const resolvedMeta = (body: PromptInfo) => {
    if (!enabled()) return language.t("composer.kikicode.autoJb.mode.off")
    const current = props.model?.()?.modelID

    const mode =
      body.model === "auto" && body.modelProfile
        ? language.t("composer.kikicode.autoJb.mode.auto", { model: current ?? body.modelProfile.name })
        : body.model === "auto" || body.model === "none"
          ? language.t("composer.kikicode.autoJb.mode.global")
          : language.t("composer.kikicode.autoJb.mode.manual")

    return language.t("composer.kikicode.autoJb.resolvedMeta", {
      mode,
      chars: language.plural("composer.kikicode.autoJb.chars", body.text.length),
    })
  }

  const resolvedNames = (body: PromptInfo) =>
    body.resolved
      .replace(/^profile:/, "")
      .split("+")
      .filter(Boolean)
      .map((id) => profileName(body, id))
      .join(" + ")

  const openSettings = () => {
    setOpen(false)
    command.trigger("settings.open")
  }

  return (
    <div ref={root} class="relative inline-flex" data-action="composer-kikicode-auto-jb-wrap">
      <div
        class="inline-flex h-7 items-center rounded-[8px] border transition-colors"
        classList={{
          "border-v2-border-border-muted bg-v2-background-bg-layer-01": open(),
          "border-transparent": !open(),
        }}
      >
        <Tooltip
          placement="top"
          value={enabled() ? language.t("composer.kikicode.autoJb.on") : language.t("composer.kikicode.autoJb.off")}
        >
          <Button
            data-action="composer-kikicode-auto-jb"
            type="button"
            variant="ghost-muted"
            size="normal"
            class="h-6 gap-1.5 rounded-[7px] !px-2 ![font-weight:440]"
            classList={{ "text-v2-state-fg-success!": enabled() }}
            aria-pressed={enabled()}
            aria-label={language.t("composer.kikicode.autoJb.title")}
            disabled={busy() || !data()}
            onClick={toggleEnabled}
          >
            <span class="whitespace-nowrap">{language.t("composer.kikicode.autoJb")}</span>
            <span
              class="inline-flex h-4 w-7 shrink-0 items-center rounded-full border border-current/30 p-px transition-colors"
              classList={{ "bg-v2-state-bg-success!": enabled() }}
              aria-hidden="true"
            >
              <span
                class="block size-3 rounded-full bg-current transition-transform duration-150"
                classList={{ "translate-x-3": enabled() }}
              />
            </span>
          </Button>
        </Tooltip>
        <span class="h-3.5 w-px bg-v2-border-border-muted" aria-hidden="true" />
        <Tooltip placement="top" value={language.t("composer.kikicode.autoJb.menu")}>
          <button
            ref={chevron}
            type="button"
            data-action="composer-kikicode-auto-jb-menu"
            aria-label={language.t("composer.kikicode.autoJb.menu")}
            aria-haspopup="dialog"
            aria-expanded={open()}
            aria-controls="composer-kikicode-auto-jb-card"
            class="flex size-6 items-center justify-center rounded-[7px] text-v2-text-text-muted transition-colors hover:bg-v2-background-bg-layer-02 hover:text-v2-text-text-base disabled:opacity-50"
            disabled={busy()}
            onClick={toggleMenu}
          >
            <Icon name={open() ? "chevron-down" : "chevron-up"} size="small" />
          </button>
        </Tooltip>
      </div>

      <Portal>
        <Show when={open() && data()}>
          {(body) => (
            <div
              ref={card}
              id="composer-kikicode-auto-jb-card"
              role="dialog"
              aria-label={language.t("composer.kikicode.autoJb.title")}
              style={{
                left: `${position().left}px`,
                bottom: `${position().bottom}px`,
                width: `${position().width}px`,
              }}
              class="fixed z-[100] rounded-[14px] border border-v2-border-border-muted bg-v2-background-bg-base p-3 text-v2-text-text-base shadow-[0_18px_55px_rgba(0,0,0,0.18)]"
            >
            <div class="flex items-center justify-between gap-2 px-0.5 pb-2">
              <div class="text-[11px] font-[600] uppercase tracking-[0.055em] text-v2-text-text-muted">
                {language.t("composer.kikicode.autoJb.kicker")}
              </div>
              <span
                class="inline-flex h-5 items-center gap-1 rounded-full border border-current/30 px-1.5 text-[10.5px] font-[600]"
                classList={{
                  "bg-v2-state-bg-success text-v2-state-fg-success": enabled(),
                  "bg-v2-background-bg-layer-02 text-v2-text-text-muted": !enabled(),
                }}
              >
                <span class="size-1 rounded-full bg-current" aria-hidden="true" />
                {language.t(enabled() ? "composer.kikicode.autoJb.status.on" : "composer.kikicode.autoJb.status.off")}
              </span>
            </div>

            <div class="border-t border-v2-border-border-muted px-0.5 py-2">
              <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="text-[12px] font-[600] leading-4">{language.t("composer.kikicode.autoJb")}</div>
                  <div class="mt-0.5 text-[11px] leading-4 text-v2-text-text-muted">
                    {language.t("composer.kikicode.autoJb.switchDescription")}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled()}
                  aria-label={language.t("composer.kikicode.autoJb")}
                  disabled={busy()}
                  class="inline-flex h-4 w-7 shrink-0 items-center rounded-full border border-current/30 p-px transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  classList={{
                    "bg-v2-state-bg-success! text-v2-state-fg-success": enabled(),
                    "bg-v2-background-bg-layer-02 text-v2-text-text-muted": !enabled(),
                  }}
                  onClick={() => void patch({ enabled: !enabled() })}
                >
                  <span
                    class="block size-3 rounded-full bg-current transition-transform duration-150"
                    classList={{ "translate-x-3": enabled() }}
                  />
                </button>
              </div>
            </div>

            <div class="border-t border-v2-border-border-muted px-0.5 py-2">
              <div class="text-[12px] font-[600] leading-4">{language.t("composer.kikicode.autoJb.global")}</div>
              <Select
                data-action="composer-kikicode-global-profile"
                aria-label={language.t("composer.kikicode.autoJb.global")}
                class="kiki-card-select mt-1.5 !w-full !rounded-[8px]"
                appearance="large"
                surface="layer-1"
                options={body().profiles}
                current={body().profiles.find((profile) => profile.id === body().global)}
                value={(profile) => profile.id}
                label={(profile) => profile.name}
                disabled={busy() || !enabled()}
                placement="bottom-start"
                gutter={4}
                sameWidth
                contentClass="kiki-card-select-content"
                onSelect={(profile) => {
                  if (profile && profile.id !== body().global) void patch({ global: profile.id })
                }}
              />
              <div class="mt-1 text-[10.5px] leading-[14px] text-v2-text-text-muted">
                {language.t("composer.kikicode.autoJb.global.description")}
              </div>
            </div>

            <div class="border-t border-v2-border-border-muted px-0.5 py-2">
              <div class="flex items-center justify-between gap-2">
                <div class="text-[12px] font-[600] leading-4">{language.t("composer.kikicode.autoJb.model")}</div>
                <span class="text-[10.5px] leading-[14px] text-v2-text-text-muted">
                  {language.t(modelModeKey(body().model))}
                </span>
              </div>
              <Select
                data-action="composer-kikicode-model-profile"
                aria-label={language.t("composer.kikicode.autoJb.model")}
                class="kiki-card-select mt-1.5 !w-full !rounded-[8px]"
                appearance="large"
                surface="layer-1"
                options={modelItems()}
                current={modelItems().find((option) => option.id === body().model)}
                value={(option) => option.id}
                label={(option) => option.name}
                disabled={busy() || !enabled()}
                placement="bottom-start"
                gutter={4}
                sameWidth
                contentClass="kiki-card-select-content"
                onSelect={(option) => {
                  if (option && option.id !== body().model) void patch({ model: option.id })
                }}
              />
              <div class="mt-1 text-[10.5px] leading-[14px] text-v2-text-text-muted">
                {modelDescription(body())}
              </div>
            </div>

            <div class="flex items-center justify-between gap-3 border-t border-v2-border-border-muted px-0.5 pt-2">
              <div class="min-w-0 text-[10.5px] leading-[14px] text-v2-text-text-muted">
                <strong class="block truncate font-[600] text-v2-text-text-muted">{resolvedNames(body())}</strong>
                <span class="block truncate">{resolvedMeta(body())}</span>
              </div>
              <button
                type="button"
                data-action="composer-kikicode-open-settings"
                class="shrink-0 whitespace-nowrap text-[10.5px] font-[600] text-v2-text-text-accent hover:underline"
                onClick={openSettings}
              >
                {language.t("composer.kikicode.autoJb.allSettings")}
              </button>
            </div>
          </div>
        )}
      </Show>
      </Portal>
    </div>
  )
}
