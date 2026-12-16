import { For, Show, createEffect, createMemo, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { TextInput } from "@opencode/ui/text-input"
import { showToast } from "@opencode/ui/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { useKikiApi } from "@/kiki-api"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import "@/settings/search.css"
import "@/settings/settings.css"

type JailbreakStatus = {
  source: string
  archiveUrl: string
  installed: number
  syncedAt?: string
  sha256?: string
  files?: string[]
}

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

type PromptSnapshot = {
  profiles: ProfileInfo[]
  model: string
  global: string
}

type Busy = "sync" | "clear" | "apply" | null

const SOURCE_LABEL = "togg53192-cmd/jailbreaks"

function summaryText(current: JailbreakStatus | undefined) {
  if (!current) return { count: 0, when: "—", sha: "" }
  const sha = current.sha256 ? ` · sha ${current.sha256.slice(0, 10)}` : ""

  return { count: current.installed, when: current.syncedAt ?? "—", sha }
}

/** Repo folder shown under a jailbreak's model name (the prompt description ends with "(folder)"). */
function profileGroup(profile: ProfileInfo) {
  const match = /\(([^()]*)\)\s*$/.exec(profile.description)

  return match?.[1] || profile.description
}

function KikiJailbreaksSettingsRow(props: { onChanged?: () => void }) {
  const language = useLanguage()
  const api = useKikiApi()
  const dialog = useDialog()
  const [status, setStatus] = createStore<{ current?: JailbreakStatus }>({})

  const refresh = async () => {
    const url = api.endpoint("/_kiki/jailbreaks")

    if (!url) return

    try {
      const response = await fetch(url, { headers: api.headers() })
      const body = (await response.json().catch(() => ({}))) as JailbreakStatus & { ok?: boolean }

      if (!response.ok || body.ok === false) return
      setStatus("current", body)
    } catch {}
  }

  let lastKey = ""
  createEffect(() => {
    const key = api.key()

    if (key === lastKey) return
    lastKey = key
    void refresh()
  })

  const description = () => {
    const current = status.current

    if (!current || current.installed === 0) {
      return language.t("settings.kikicode.jailbreaks.description", { source: SOURCE_LABEL })
    }

    const parts = summaryText(current)

    return language.t("settings.kikicode.jailbreaks.installed", {
      count: parts.count,
      when: parts.when,
      sha: parts.sha,
    })
  }

  return (
    <SettingsList>
      <SettingsRow title={language.t("settings.kikicode.jailbreaks.title")} description={description()}>
        <Button
          data-action="settings-kikicode-jailbreaks-open"
          variant="ghost-muted"
          size="normal"
          onClick={() =>
            void dialog.show(() => (
              <KikiJailbreaksDialog
                onChanged={() => {
                  void refresh()
                  props.onChanged?.()
                }}
              />
            ))
          }
        >
          {language.t("settings.kikicode.jailbreaks.action")}
        </Button>
      </SettingsRow>
    </SettingsList>
  )
}

function KikiJailbreaksDialog(props: { onChanged?: () => void }) {
  const language = useLanguage()
  const api = useKikiApi()
  const dialog = useDialog()

  const [state, setState] = createStore<{
    status?: JailbreakStatus
    prompt?: PromptSnapshot
    loading: boolean
    busy: Busy
    error?: string
    query: string
    selected: string[]
    selectedOpen: boolean
    flashId?: string
  }>({
    loading: true,
    busy: null,
    query: "",
    selected: [],
    selectedOpen: false,
  })

  const jailbreaks = createMemo(() => (state.prompt?.profiles ?? []).filter((profile) => profile.id.startsWith("jb-")))

  const filtered = createMemo(() => {
    const search = state.query.trim().toLowerCase()
    const list = jailbreaks()

    if (!search) return list

    return list.filter((profile) =>
      `${profile.name} ${profile.id} ${profile.description} ${profile.match.join(" ")}`.toLowerCase().includes(search),
    )
  })

  const savedSelection = createMemo(() => {
    const available = new Set(jailbreaks().map((profile) => profile.id))
    const selected = state.prompt?.model

    return selected && selected.startsWith("jb-") && available.has(selected) ? [selected] : []
  })

  const selectedIds = createMemo(() => new Set(state.selected))

  const selectedProfiles = createMemo(() => {
    const byId = new Map(jailbreaks().map((profile) => [profile.id, profile] as const))

    return state.selected.flatMap((id) => {
      const profile = byId.get(id)

      return profile ? [profile] : []
    })
  })

  const dirty = createMemo(() => {
    const saved = savedSelection()

    return saved.length !== state.selected.length || saved.some((id, index) => id !== state.selected[index])
  })

  const rows = new Map<string, HTMLElement>()
  let flashTimer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(flashTimer))

  const resetSelection = () => setState("selected", [...savedSelection()])

  const load = async () => {
    const statusUrl = api.endpoint("/_kiki/jailbreaks")
    const promptUrl = api.endpoint("/_kiki/prompt")

    if (!statusUrl || !promptUrl) {
      setState({ loading: false, error: language.t("settings.kikicode.migrate.noServer") })

      return
    }

    setState({ loading: true, error: undefined })

    try {
      const [statusRes, promptRes] = await Promise.all([
        fetch(statusUrl, { headers: api.headers() }),
        fetch(promptUrl, { headers: api.headers() }),
      ])

      const statusBody = (await statusRes.json().catch(() => ({}))) as JailbreakStatus & { ok?: boolean }

      const promptBody = (await promptRes.json().catch(() => ({}))) as PromptSnapshot & {
        ok?: boolean
        error?: string
      }

      if (!promptRes.ok || promptBody.ok === false) throw new Error(promptBody.error ?? `HTTP ${promptRes.status}`)

      if (statusRes.ok && statusBody.ok !== false) setState("status", statusBody)
      setState("prompt", promptBody)
      resetSelection()
    } catch (cause) {
      setState("error", cause instanceof Error ? cause.message : String(cause))
    } finally {
      setState("loading", false)
    }
  }

  onMount(() => {
    void load()
  })

  const readPrompt = async () => {
    const url = api.endpoint("/_kiki/prompt")

    if (!url) return
    const response = await fetch(url, { headers: api.headers() })
    const body = (await response.json().catch(() => ({}))) as PromptSnapshot & { ok?: boolean; error?: string }

    if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
    setState("prompt", body)
    resetSelection()
  }

  const readStatus = async () => {
    const url = api.endpoint("/_kiki/jailbreaks")

    if (!url) return
    const response = await fetch(url, { headers: api.headers() })
    const body = (await response.json().catch(() => ({}))) as JailbreakStatus & { ok?: boolean; error?: string }

    if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
    setState("status", body)
  }

  const sync = async () => {
    const url = api.endpoint("/_kiki/jailbreaks")

    if (!url || state.busy) return
    setState({ busy: "sync", error: undefined })

    try {
      const response = await fetch(url, { method: "POST", headers: api.headers(true), body: "{}" })
      const body = (await response.json().catch(() => ({}))) as JailbreakStatus & { ok?: boolean; error?: string }

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      setState("status", body)
      await readPrompt()
      showToast({
        variant: "success",
        title: language.t("settings.kikicode.jailbreaks.title"),
        description: language.t("settings.kikicode.jailbreaks.syncSuccess", { count: body.installed ?? 0 }),
      })
      props.onChanged?.()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setState("error", message)
      showToast({
        variant: "error",
        title: language.t("settings.kikicode.jailbreaks.title"),
        description: language.t("settings.kikicode.jailbreaks.failed", { message }),
      })
    } finally {
      setState("busy", null)
    }
  }

  const clear = async () => {
    const url = api.endpoint("/_kiki/jailbreaks/clear")

    if (!url || state.busy) return
    setState({ busy: "clear", error: undefined })

    try {
      const response = await fetch(url, { method: "POST", headers: api.headers(true), body: "{}" })
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; removed?: number }

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      await Promise.all([readStatus(), readPrompt()])
      showToast({
        variant: "success",
        title: language.t("settings.kikicode.jailbreaks.title"),
        description: language.t("settings.kikicode.jailbreaks.clearSuccess", { count: body.removed ?? 0 }),
      })
      props.onChanged?.()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setState("error", message)
      showToast({
        variant: "error",
        title: language.t("settings.kikicode.jailbreaks.title"),
        description: language.t("settings.kikicode.jailbreaks.failed", { message }),
      })
    } finally {
      setState("busy", null)
    }
  }

  const apply = async () => {
    const url = api.endpoint("/_kiki/prompt")

    if (!url || state.busy || !dirty()) return
    setState({ busy: "apply", error: undefined })

    try {
      const available = new Set(jailbreaks().map((profile) => profile.id))
      const selected = state.selected.find((id) => available.has(id)) ?? "auto"

      const response = await fetch(url, {
        method: "POST",
        headers: api.headers(true),
        body: JSON.stringify({ model: selected }),
      })

      const body = (await response.json().catch(() => ({}))) as PromptSnapshot & { ok?: boolean; error?: string }

      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      setState("prompt", body)
      resetSelection()
      props.onChanged?.()
      showToast({
        variant: "success",
        title: language.t("settings.kikicode.jailbreaks.title"),
        description: language.t("settings.kikicode.jailbreaks.applySuccess"),
      })
      dialog.close()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setState("error", message)
      showToast({
        variant: "error",
        title: language.t("settings.kikicode.jailbreaks.title"),
        description: language.t("settings.kikicode.jailbreaks.failed", { message }),
      })
    } finally {
      setState("busy", null)
    }
  }

  const setSelected = (id: string, checked: boolean) => {
    if (state.busy) return
    setState("error", undefined)
    setState("selected", checked ? [id] : [])
  }

  const reveal = (id: string) => {
    if (state.busy) return
    setState("query", "")
    setState("flashId", id)
    requestAnimationFrame(() => rows.get(id)?.scrollIntoView({ block: "center" }))
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => setState("flashId", undefined), 1200)
  }

  const footerText = () => {
    const current = state.status

    if (!current) return ""
    const parts = summaryText(current)

    return language.t("settings.kikicode.jailbreaks.installed", {
      count: parts.count,
      when: parts.when,
      sha: parts.sha,
    })
  }

  return (
    <Dialog
      fit
      preventBackdropDismiss={state.busy !== null}
      containerClass="!w-[min(calc(100vw_-_32px),640px)] !max-h-[calc(100vh_-_32px)]"
    >
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup
          title={language.t("settings.kikicode.jailbreaks.dialog.title")}
          description={language.t("settings.kikicode.jailbreaks.dialog.description", { source: SOURCE_LABEL })}
        />
      </DialogHeader>
      <DialogBody>
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-2">
          <Show
            when={!state.loading}
            fallback={
              <div class="flex items-center justify-center gap-2 py-8 text-[13px] leading-5 text-v2-text-text-muted">
                <Loader class="size-4" />
                {language.t("settings.kikicode.jailbreaks.loading")}
              </div>
            }
          >
            <Show
              when={state.prompt}
              fallback={
                <div class="flex flex-col items-start gap-3 px-1 py-4">
                  <div class="text-[13px] leading-5 text-v2-state-fg-danger">
                    {state.error ?? language.t("settings.kikicode.migrate.noServer")}
                  </div>
                  <Button
                    data-action="settings-kikicode-jailbreaks-retry"
                    variant="ghost-muted"
                    onClick={() => void load()}
                  >
                    {language.t("settings.kikicode.retry")}
                  </Button>
                </div>
              }
            >
              <div
                class="settings-tab-search settings-filter-search mb-2 shrink-0"
                data-component="settings-filter-search"
              >
                <TextInput
                  data-action="settings-kikicode-jailbreaks-search"
                  type="search"
                  appearance="base"
                  leadingIcon={<Icon name="magnifying-glass" size="small" />}
                  placeholder={language.t("settings.kikicode.jailbreaks.search")}
                  aria-label={language.t("settings.kikicode.jailbreaks.search")}
                  value={state.query}
                  disabled={state.busy === "apply"}
                  showClearButton={state.query.length > 0}
                  clearIcon="circle-xmark"
                  onClearClick={() => setState("query", "")}
                  onInput={(event) => setState("query", event.currentTarget.value)}
                  spellcheck={false}
                  autocorrect="off"
                  autocomplete="off"
                  autocapitalize="off"
                />
              </div>

              <div class="mb-2 shrink-0 overflow-hidden rounded-[6px] border border-v2-border-border-muted bg-v2-background-bg-layer-01">
                <button
                  type="button"
                  data-action="settings-kikicode-jailbreaks-selected-toggle"
                  aria-expanded={state.selectedOpen}
                  class="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-v2-background-bg-layer-02"
                  onClick={() => setState("selectedOpen", !state.selectedOpen)}
                >
                  <span class="flex min-w-0 items-center gap-1.5 text-[12px] font-[530] leading-4 text-v2-text-text-base">
                    <span
                      class="flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted transition-transform duration-150"
                      classList={{ "-rotate-90": !state.selectedOpen }}
                    >
                      <Icon name="chevron-down" size="small" />
                    </span>
                    <span class="truncate">
                      {language.t("settings.kikicode.jailbreaks.selected", { count: state.selected.length })}
                    </span>
                  </span>
                  <span class="flex shrink-0 items-center gap-2 text-[11px] leading-4">
                    <Show when={dirty()}>
                      <span class="text-v2-text-text-accent">
                        {language.t("settings.kikicode.jailbreaks.unsaved")}
                      </span>
                    </Show>
                    <Show when={state.query.trim().length > 0}>
                      <span class="text-v2-text-text-muted">
                        {language.t("settings.kikicode.jailbreaks.count", {
                          shown: filtered().length,
                          total: jailbreaks().length,
                        })}
                      </span>
                    </Show>
                  </span>
                </button>
                <Show when={state.selectedOpen}>
                  <div
                    class="border-t border-v2-border-border-muted px-2.5 py-2"
                    data-action="settings-kikicode-jailbreaks-selected-panel"
                  >
                    <Show
                      when={selectedProfiles().length > 0}
                      fallback={
                        <span class="block text-[11px] leading-4 text-v2-text-text-muted">
                          {language.t("settings.kikicode.jailbreaks.selected.empty")}
                        </span>
                      }
                    >
                      <MenuScroll class="max-h-[112px]">
                        <div class="flex flex-wrap gap-1.5 pr-2">
                          <For each={selectedProfiles()}>
                            {(profile) => (
                              <span class="inline-flex max-w-full items-center gap-0.5 rounded-[4px] border border-v2-border-border-muted bg-v2-background-bg-layer-02 py-0.5 pl-2 pr-0.5 text-[11px] leading-4 text-v2-text-text-base">
                                <button
                                  type="button"
                                  class="min-w-0 max-w-[200px] truncate text-left hover:text-v2-text-text-accent disabled:cursor-default disabled:opacity-50"
                                  title={language.t("settings.kikicode.jailbreaks.selected.reveal", {
                                    name: profile.name,
                                  })}
                                  aria-label={language.t("settings.kikicode.jailbreaks.selected.reveal", {
                                    name: profile.name,
                                  })}
                                  disabled={state.busy !== null}
                                  onClick={() => reveal(profile.id)}
                                >
                                  {profile.name}
                                </button>
                                <button
                                  type="button"
                                  data-action={`settings-kikicode-jailbreak-selected-remove-${profile.id}`}
                                  class="flex size-4 shrink-0 items-center justify-center rounded-[3px] text-v2-icon-icon-muted hover:bg-v2-background-bg-layer-03 hover:text-v2-text-text-base disabled:opacity-50"
                                  aria-label={language.t("settings.kikicode.jailbreaks.selected.remove", {
                                    name: profile.name,
                                  })}
                                  title={language.t("settings.kikicode.jailbreaks.selected.remove", {
                                    name: profile.name,
                                  })}
                                  disabled={state.busy !== null}
                                  onClick={() => setSelected(profile.id, false)}
                                >
                                  <Icon name="xmark-small" size="small" />
                                </button>
                              </span>
                            )}
                          </For>
                        </div>
                      </MenuScroll>
                    </Show>
                  </div>
                </Show>
              </div>

              <MenuScroll class="min-h-0 flex-1" viewportClass="px-1" data-action="settings-kikicode-jailbreaks-list">
                <Show
                  when={jailbreaks().length > 0}
                  fallback={
                    <div class="px-1 py-6 text-[12px] leading-[18px] text-v2-text-text-muted">
                      {language.t("settings.kikicode.jailbreaks.empty")}
                    </div>
                  }
                >
                  <Show
                    when={filtered().length > 0}
                    fallback={
                      <div class="px-1 py-6 text-[12px] leading-[18px] text-v2-text-text-muted">
                        {language.t("settings.kikicode.jailbreaks.emptySearch")}
                      </div>
                    }
                  >
                    <div class="flex flex-col">
                      <For each={filtered()}>
                        {(profile) => (
                          <label
                            ref={(element) => rows.set(profile.id, element)}
                            class="flex cursor-pointer items-center gap-2.5 border-b border-v2-border-border-muted px-2 py-2 last:border-0 hover:bg-v2-background-bg-layer-02"
                            classList={{ "bg-v2-background-bg-layer-03": state.flashId === profile.id }}
                            data-action={`settings-kikicode-jailbreak-row-${profile.id}`}
                            data-profile-id={profile.id}
                          >
                            <input
                              type="checkbox"
                              class="size-3.5 shrink-0 cursor-pointer"
                              style={{ "accent-color": "var(--v2-background-bg-accent)" }}
                              checked={selectedIds().has(profile.id)}
                              disabled={state.busy !== null}
                              onChange={(event) => setSelected(profile.id, event.currentTarget.checked)}
                            />
                            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span
                                class="truncate text-[12.5px] font-[530] leading-4 text-v2-text-text-base"
                                title={profile.name}
                              >
                                {profile.name}
                              </span>
                              <span
                                class="truncate text-[11px] leading-4 text-v2-text-text-muted"
                                title={profile.description}
                              >
                                {profileGroup(profile)}
                              </span>
                            </span>
                          </label>
                        )}
                      </For>
                    </div>
                  </Show>
                </Show>
              </MenuScroll>
            </Show>
          </Show>
        </div>
      </DialogBody>
      <DialogFooter>
        <div class="me-auto min-w-0 self-center text-[12px] leading-[18px] text-v2-text-text-muted [overflow-wrap:anywhere]">
          <Show when={state.error} fallback={<span>{footerText()}</span>}>
            {(message) => (
              <span class="text-v2-state-fg-danger">
                {language.t("settings.kikicode.jailbreaks.failed", { message: message() })}
              </span>
            )}
          </Show>
        </div>
        <Show when={(state.status?.installed ?? 0) > 0}>
          <Button
            data-action="settings-kikicode-jailbreaks-clear"
            variant="ghost-muted"
            class="shrink-0 whitespace-nowrap"
            disabled={state.busy !== null}
            onClick={() => void clear()}
          >
            {state.busy === "clear"
              ? language.t("settings.kikicode.jailbreaks.clearing")
              : language.t("settings.kikicode.jailbreaks.clear")}
          </Button>
        </Show>
        <Button
          data-action="settings-kikicode-jailbreaks-close"
          variant="ghost-muted"
          class="shrink-0 whitespace-nowrap"
          disabled={state.busy !== null}
          onClick={() => dialog.close()}
        >
          {language.t("settings.kikicode.jailbreaks.close")}
        </Button>
        <Button
          data-action="settings-kikicode-jailbreaks-sync"
          variant={(state.status?.installed ?? 0) > 0 ? "ghost-muted" : "neutral"}
          class="shrink-0 whitespace-nowrap"
          disabled={state.busy !== null}
          onClick={() => void sync()}
        >
          {state.busy === "sync"
            ? language.t("settings.kikicode.jailbreaks.syncing")
            : language.t("settings.kikicode.jailbreaks.sync")}
        </Button>
        <Button
          data-action="settings-kikicode-jailbreaks-apply"
          variant="neutral"
          class="shrink-0 whitespace-nowrap"
          disabled={state.busy !== null || !dirty()}
          onClick={() => void apply()}
        >
          {state.busy === "apply"
            ? language.t("settings.kikicode.jailbreaks.applying")
            : language.t("settings.kikicode.jailbreaks.apply")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

export function KikiJailbreaksSettings(props: { onChanged?: () => void }) {
  return <KikiJailbreaksSettingsRow onChanged={props.onChanged} />
}
