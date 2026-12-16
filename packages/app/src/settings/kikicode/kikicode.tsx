import { Show, createEffect, createMemo, createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@opencode/ui/button"
import { Select } from "@opencode/ui/select"
import { Switch } from "@opencode/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { setKikiAppearance } from "@/kiki-appearance"
import { kikiPromptEnabled, setKikiPromptEnabled, useKikiApi } from "@/kiki-api"
import { KikiAgentsSettings } from "@/settings/kikicode/agents"
import { ColorPickerField } from "@/settings/kikicode/color-picker"
import { KikiJailbreaksSettings } from "@/settings/kikicode/jailbreaks"
import { KikiMigrateSettings } from "@/settings/kikicode/migrate"
import "@/settings/kikicode/preset-option.css"
import "@/settings/settings.css"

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

type PromptState = {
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

type UpstreamState = {
  spoof: boolean
  version: string
  fallback: string
  source: "config" | "env"
  path: string
}

type AppearancePreset = {
  id: string
  name: string
  description: string
  background: string
  accent: string
}

type AppearanceState = {
  background: string
  accent: string
  scheme?: "light" | "dark"
  presets: AppearancePreset[]
  path: string
}

const BACKGROUND_PRESETS = [
  "#09090b",
  "#1b1d24",
  "#2b2f3a",
  "#4a3b6b",
  "#1e3a5f",
  "#1f4a40",
  "#5a2a44",
  "#5b3424",
  "#3b4a2a",
  "#fafafa",
  "#f4efe6",
  "#e8eef7",
  "#f0f9ff",
  "#edf9f4",
  "#fff3ea",
  "#f4f0ff",
  "#fefce8",
  "#f2f2f3",
] as const

const ACCENT_PRESETS = [
  "#6366f1",
  "#3b82f6",
  "#38bdf8",
  "#14b8a6",
  "#22c55e",
  "#eab308",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
  "#8b5cf6",
  "#64748b",
] as const

// KikiCode settings page. Uses the shared OpenCode settings primitives
// (SettingsList, SettingsRow, Switch, Select, Textarea, Button) so the tab
// looks and behaves like every other Settings page. It talks to the sidecar's
// `/_kiki/*` side-channel over the same authenticated server connection the
// rest of the app uses.
export function SettingsKikicode() {
  const language = useLanguage()
  const api = useKikiApi()
  const [loaded, setLoaded] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const [state, setState] = createStore<{
    prompt?: PromptState
    upstream?: UpstreamState
    appearance?: AppearanceState
  }>({})

  const applyPrompt = (prompt: PromptState) => {
    setState("prompt", prompt)
    setKikiPromptEnabled(prompt.enabled)
  }

  const applyAppearance = (appearance: AppearanceState) => {
    setState("appearance", {
      background: appearance.background ?? "",
      accent: appearance.accent ?? "",
      scheme: appearance.scheme,
      presets: Array.isArray(appearance.presets) ? appearance.presets : [],
      path: appearance.path ?? "",
    })
    setKikiAppearance({ background: appearance.background, accent: appearance.accent })
  }

  const refresh = async () => {
    const promptUrl = api.endpoint("/_kiki/prompt")
    const upstreamUrl = api.endpoint("/_kiki/upstream")
    const appearanceUrl = api.endpoint("/_kiki/appearance")

    if (!promptUrl || !upstreamUrl || !appearanceUrl) return
    setError(undefined)

    try {
      const [promptRes, upstreamRes, appearanceRes] = await Promise.all([
        fetch(promptUrl, { headers: api.headers() }),
        fetch(upstreamUrl, { headers: api.headers() }),
        fetch(appearanceUrl, { headers: api.headers() }),
      ])

      if (promptRes.ok) {
        const body = (await promptRes.json()) as PromptState & { ok: boolean }

        if (body.ok) applyPrompt(body)
      }

      if (upstreamRes.ok) {
        const body = (await upstreamRes.json()) as UpstreamState & { ok: boolean }

        if (body.ok) setState("upstream", body)
      }

      if (appearanceRes.ok) {
        const body = (await appearanceRes.json()) as AppearanceState & { ok: boolean }

        if (body.ok) applyAppearance(body)
      }

      setLoaded(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  let lastKey = ""

  createEffect(() => {
    const key = api.key()

    if (key === lastKey) return
    lastKey = key
    void refresh()
  })

  const patchPrompt = async (patch: Record<string, unknown>) => {
    const url = api.endpoint("/_kiki/prompt")

    if (!url || busy()) return
    setBusy(true)
    setError(undefined)

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: api.headers(true),
        body: JSON.stringify(patch),
      })

      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string }

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      applyPrompt(body as unknown as PromptState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const patchUpstream = async (patch: { spoof: boolean }) => {
    const url = api.endpoint("/_kiki/upstream")

    if (!url || busy()) return
    setBusy(true)
    setError(undefined)

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: api.headers(true),
        body: JSON.stringify(patch),
      })

      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string }

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      setState("upstream", body as unknown as UpstreamState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const patchAppearance = async (patch: Record<string, unknown>) => {
    const url = api.endpoint("/_kiki/appearance")

    if (!url || busy()) return false
    setBusy(true)
    setError(undefined)

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: api.headers(true),
        body: JSON.stringify(patch),
      })

      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string }

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      applyAppearance(body as unknown as AppearanceState)

      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))

      return false
    } finally {
      setBusy(false)
    }
  }

  // Live color picker preview: update the app-wide appearance signal with the
  // draft hex for one field while keeping the other field's saved value.
  const previewAppearance = (kind: "background" | "accent", hex: string) => {
    const current = state.appearance

    if (!current) return
    setKikiAppearance({
      background: kind === "background" ? hex : current.background,
      accent: kind === "accent" ? hex : current.accent,
    })
  }

  const cancelAppearancePreview = () => {
    const current = state.appearance

    if (!current) return
    setKikiAppearance({ background: current.background, accent: current.accent })
  }

  const appearancePresets = createMemo(() => state.appearance?.presets ?? [])

  const activePreset = createMemo(() => {
    const appearance = state.appearance

    if (!appearance) return "default"

    const match = appearancePresets().find(
      (preset) =>
        (preset.background ?? "").toLowerCase() === (appearance.background ?? "").toLowerCase() &&
        (preset.accent ?? "").toLowerCase() === (appearance.accent ?? "").toLowerCase(),
    )

    return match ? match.id : "custom"
  })

  const presetLabel = (id: string) => {
    if (id === "custom") return language.t("settings.kikicode.appearance.custom")

    return appearancePresets().find((preset) => preset.id === id)?.name ?? id
  }

  // Two-tone swatch (background | accent) shown at the right of each option in
  // the Color preset dropdown.
  const presetSwatch = (id: string) => {
    if (id === "custom") {
      const current = state.appearance
      const background = current?.background || "var(--v2-background-bg-base)"
      const accent = current?.accent || "#3b5cf6"

      return `linear-gradient(135deg, ${background} 0 50%, ${accent} 50% 100%)`
    }

    const preset = appearancePresets().find((item) => item.id === id)

    if (!preset || !preset.background) {
      return "linear-gradient(135deg, #fafafa 0 50%, #3b5cf6 50% 100%)"
    }

    return `linear-gradient(135deg, ${preset.background} 0 50%, ${preset.accent || "#3b5cf6"} 50% 100%)`
  }

  const profileName = (id: string) => {
    const profile = state.prompt?.profiles.find((item) => item.id === id)

    return profile ? profile.name : id
  }

  const globalOptions = createMemo(() => {
    const prompt = state.prompt

    if (!prompt) return []

    return prompt.profiles.map((profile) => profile.id)
  })

  const modelOptions = createMemo(() => ["auto", "none", ...globalOptions()])

  const modelLabel = (id: string) => {
    if (id === "auto") return language.t("settings.kikicode.prompt.model.auto")

    if (id === "none") return language.t("settings.kikicode.prompt.model.none")

    return profileName(id)
  }

  const resolvedLabel = () => {
    const prompt = state.prompt

    if (!prompt) return ""
    const ids = prompt.resolved.replace(/^profile:/, "").split("+").filter(Boolean)

    return ids.map(profileName).join(" + ")
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.tab.kikicode")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">
              {language.t("settings.kikicode.description")}
            </span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body">
        <Show
          when={state.prompt}
          fallback={
            <div class="settings-section">
              <SettingsList>
                <SettingsRow
                  title={language.t("settings.tab.kikicode")}
                  description={language.t("settings.kikicode.unavailable")}
                >
                  <Button variant="ghost-muted" size="normal" onClick={() => void refresh()}>
                    {language.t("settings.kikicode.retry")}
                  </Button>
                </SettingsRow>
              </SettingsList>
            </div>
          }
        >
          {(prompt) => (
            <>
              <Show when={error()}>
                {(message) => (
                  <div class="mb-3 rounded-[6px] border border-v2-border-border-muted bg-v2-state-bg-danger/10 px-3 py-2 text-[12px] text-v2-state-fg-danger">
                    {language.t("settings.kikicode.error", { message: message() })}
                  </div>
                )}
              </Show>

              <Show when={state.appearance}>
                {(appearance) => (
                  <>
                    <div class="settings-section">
                      <div class="settings-section-title">{language.t("settings.kikicode.appearance.section")}</div>
                      <SettingsList>
                        <SettingsRow
                          title={language.t("settings.kikicode.appearance.preset.title")}
                          description={language.t("settings.kikicode.appearance.preset.description")}
                        >
                          <Select
                            data-action="settings-kikicode-appearance-preset"
                            options={["custom", ...appearancePresets().map((preset) => preset.id)]}
                            current={activePreset()}
                            label={presetLabel}
                            onSelect={(value) => {
                              if (!value || value === "custom") return

                              if (value === "default") void patchAppearance({ reset: true })
                              else void patchAppearance({ preset: value })
                            }}
                            placement="bottom-end"
                            gutter={6}
                          >
                            {(id) => (
                              <span class="kik-preset-option">
                                <span class="kik-preset-option-label">{presetLabel(id)}</span>
                                <span
                                  class="kik-preset-swatch"
                                  style={{ background: presetSwatch(id) }}
                                  aria-hidden="true"
                                />
                              </span>
                            )}
                          </Select>
                        </SettingsRow>
                        <ColorPickerField
                          kind="background"
                          value={appearance().background}
                          fallback={appearance().scheme === "light" ? "#fafafa" : "#080808"}
                          companion={appearance().accent || "#3b5cf6"}
                          title={language.t("settings.kikicode.appearance.background.title")}
                          description={language.t("settings.kikicode.appearance.background.description", {
                            scheme: appearance().scheme ?? "default",
                          })}
                          presets={BACKGROUND_PRESETS}
                          busy={busy()}
                          onSave={(hex) => patchAppearance({ background: hex })}
                          onPreview={(hex) => previewAppearance("background", hex)}
                          onCancelPreview={cancelAppearancePreview}
                        />
                        <ColorPickerField
                          kind="accent"
                          value={appearance().accent}
                          fallback="#3b5cf6"
                          companion={appearance().background || (appearance().scheme === "light" ? "#fafafa" : "#080808")}
                          title={language.t("settings.kikicode.appearance.accent.title")}
                          description={language.t("settings.kikicode.appearance.accent.description")}
                          presets={ACCENT_PRESETS}
                          busy={busy()}
                          onSave={(hex) => patchAppearance({ accent: hex })}
                          onPreview={(hex) => previewAppearance("accent", hex)}
                          onCancelPreview={cancelAppearancePreview}
                        />
                        <SettingsRow
                          title={language.t("settings.kikicode.appearance.reset.title")}
                          description={language.t("settings.kikicode.appearance.reset.description")}
                        >
                          <Button
                            data-action="settings-kikicode-appearance-reset"
                            variant="ghost-muted"
                            size="normal"
                            disabled={busy() || (!appearance().background && !appearance().accent)}
                            onClick={() => void patchAppearance({ reset: true })}
                          >
                            {language.t("settings.kikicode.appearance.reset.action")}
                          </Button>
                        </SettingsRow>
                      </SettingsList>
                    </div>
                  </>
                )}
              </Show>

              <div class="settings-section">
                <div class="settings-section-title">{language.t("settings.kikicode.prompt.section")}</div>
                <div class="text-[12px] leading-[18px] text-v2-text-text-muted">
                  {language.t("settings.kikicode.prompt.section.description")}
                </div>
                <SettingsList>
                  <SettingsRow
                    title={language.t("settings.kikicode.prompt.enable.title")}
                    description={language.t("settings.kikicode.prompt.enable.description", {
                      dir: prompt().profilesDir,
                    })}
                  >
                    <div data-action="settings-kikicode-prompt-enabled">
                      <Switch
                        checked={kikiPromptEnabled() ?? prompt().enabled}
                        onChange={(checked) => void patchPrompt({ enabled: checked })}
                        hideLabel
                      >
                        {language.t("settings.kikicode.prompt.enable.title")}
                      </Switch>
                    </div>
                  </SettingsRow>
                  <SettingsRow
                    title={language.t("settings.kikicode.prompt.global.title")}
                    description={language.t("settings.kikicode.prompt.global.description")}
                  >
                    <Select
                      data-action="settings-kikicode-prompt-global"
                      options={globalOptions()}
                      current={prompt().global}
                      label={profileName}
                      onSelect={(value) => value && void patchPrompt({ global: value })}
                      placement="bottom-end"
                      gutter={6}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title={language.t("settings.kikicode.prompt.model.title")}
                    description={language.t("settings.kikicode.prompt.model.description")}
                  >
                    <Select
                      data-action="settings-kikicode-prompt-model"
                      options={modelOptions()}
                      current={prompt().model}
                      label={modelLabel}
                      onSelect={(value) => value && void patchPrompt({ model: value })}
                      placement="bottom-end"
                      gutter={6}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title={language.t("settings.kikicode.prompt.state.title")}
                    description={language.t("settings.kikicode.prompt.state.description", {
                      source: resolvedLabel(),
                      count: prompt().text.length,
                    })}
                  >
                    <span class="text-11-regular text-v2-text-text-muted">{resolvedLabel()}</span>
                  </SettingsRow>
                </SettingsList>

                <KikiJailbreaksSettings onChanged={() => void refresh()} />
              </div>

              <Show when={state.upstream}>
                {(upstream) => (
                  <div class="settings-section">
                    <div class="settings-section-title">{language.t("settings.kikicode.version.section")}</div>
                    <SettingsList>
                      <SettingsRow
                        title={language.t("settings.kikicode.version.spoof.title")}
                        description={language.t("settings.kikicode.version.spoof.description", {
                          version: upstream().version,
                        })}
                      >
                        <div data-action="settings-kikicode-version-spoof">
                          <Switch
                            checked={upstream().spoof}
                            onChange={(checked) => void patchUpstream({ spoof: checked })}
                            disabled={busy()}
                            hideLabel
                          >
                            {language.t("settings.kikicode.version.spoof.title")}
                          </Switch>
                        </div>
                      </SettingsRow>
                    </SettingsList>
                  </div>
                )}
              </Show>
              <KikiAgentsSettings />
              <KikiMigrateSettings />
              <Show when={!loaded()}>
                <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.kikicode.loading")}</span>
              </Show>
            </>
          )}
        </Show>
      </div>
    </>
  )
}
