import { For, Show, createMemo, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Loader } from "@opencode/ui/loader"
import { Switch } from "@opencode/ui/switch"
import { showToast } from "@opencode/ui/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { useKikiApi } from "@/kiki-api"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import "@/settings/settings.css"

type MigrateCategoryId = "settings" | "credentials" | "sessions" | "agents" | "extensions" | "models" | "prompts"

type MigrateItem = {
  id: string
  label: string
  detail?: string
  bytes?: number
}

type PlanCategory = {
  id: MigrateCategoryId
  available: boolean
  files: number
  bytes: number
  items?: MigrateItem[]
}

type MigratePlan = {
  source: { config: string; state: string }
  target: { config: string; state: string }
  categories: PlanCategory[]
}

type MigrateResultCategory = {
  id: MigrateCategoryId
  copied: number
  overwritten: number
  bytes: number
}

type MigrateResult = {
  categories: MigrateResultCategory[]
  copied: number
  overwritten: number
  bytes: number
  backup?: string
}

const CATEGORY_KEYS = {
  settings: {
    title: "settings.kikicode.migrate.category.settings.title",
    description: "settings.kikicode.migrate.category.settings.description",
  },
  credentials: {
    title: "settings.kikicode.migrate.category.credentials.title",
    description: "settings.kikicode.migrate.category.credentials.description",
  },
  sessions: {
    title: "settings.kikicode.migrate.category.sessions.title",
    description: "settings.kikicode.migrate.category.sessions.description",
  },
  agents: {
    title: "settings.kikicode.migrate.category.agents.title",
    description: "settings.kikicode.migrate.category.agents.description",
  },
  extensions: {
    title: "settings.kikicode.migrate.category.extensions.title",
    description: "settings.kikicode.migrate.category.extensions.description",
  },
  models: {
    title: "settings.kikicode.migrate.category.models.title",
    description: "settings.kikicode.migrate.category.models.description",
  },
  prompts: {
    title: "settings.kikicode.migrate.category.prompts.title",
    description: "settings.kikicode.migrate.category.prompts.description",
  },
} as const satisfies Record<MigrateCategoryId, { title: string; description: string }>

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// Settings → KikiCode: transfer user data from an OpenCode installation into
// KikiCode's isolated roots. The row opens a full modal Dialog (OpenCode's
// dialog stack/backdrop/focus handling) with one switch per data category,
// expandable per-category item pickers (specific sessions, agents, files,
// credentials), source paths, Transfer / Cancel actions and an inline result.
export function KikiMigrateSettings() {
  const language = useLanguage()
  const dialog = useDialog()

  return (
    <div class="settings-section">
      <div class="settings-section-title">{language.t("settings.kikicode.migrate.section")}</div>
      <SettingsList>
        <SettingsRow
          title={language.t("settings.kikicode.migrate.title")}
          description={language.t("settings.kikicode.migrate.description")}
        >
          <Button
            data-action="settings-kikicode-migrate-open"
            variant="ghost-muted"
            size="normal"
            onClick={() => void dialog.show(() => <KikiMigrateDialog />)}
          >
            {language.t("settings.kikicode.migrate.action")}
          </Button>
        </SettingsRow>
      </SettingsList>
    </div>
  )
}

function KikiMigrateDialog() {
  const language = useLanguage()
  const api = useKikiApi()
  const dialog = useDialog()
  const [state, setState] = createStore<{
    loading: boolean
    busy: boolean
    plan?: MigratePlan
    picked: Record<string, Record<string, boolean>>
    expanded: Record<string, boolean>
    query: Record<string, string>
    error?: string
    result?: MigrateResult
  }>({ loading: true, busy: false, picked: {}, expanded: {}, query: {} })
  let requestId = 0

  const keyFor = (id: string) => CATEGORY_KEYS[id as MigrateCategoryId]
  const itemsOf = (category: PlanCategory) => category.items ?? []
  const pickedMap = (id: string) => state.picked[id] ?? {}
  const pickedItems = (category: PlanCategory) => itemsOf(category).filter((item) => pickedMap(category.id)[item.id] === true)
  const pickedCount = (category: PlanCategory) => pickedItems(category).length
  const available = (category: PlanCategory) => category.available && itemsOf(category).length > 0
  const allPicked = (category: PlanCategory) => {
    const items = itemsOf(category)
    return items.length > 0 && pickedCount(category) === items.length
  }
  const locked = (category: PlanCategory) => !available(category) || state.busy || state.loading

  const selectedCategories = createMemo(() =>
    (state.plan?.categories ?? [])
      .filter((category) => available(category))
      .map((category) => ({ category, items: pickedItems(category) }))
      .filter((entry) => entry.items.length > 0),
  )
  const selectedSummary = createMemo(() => {
    const selected = selectedCategories()
    return {
      files: selected.reduce((total, entry) => total + entry.items.length, 0),
      categories: selected.length,
    }
  })

  const fetchPlan = async () => {
    const url = api.endpoint("/_kiki/migrate")
    if (!url) {
      setState("loading", false)
      setState("error", language.t("settings.kikicode.migrate.noServer"))
      return
    }
    const id = ++requestId
    setState("loading", true)
    setState("error", undefined)
    try {
      const response = await fetch(url, { headers: api.headers() })
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string } & Partial<MigratePlan>
      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      if (id !== requestId) return
      const categories = Array.isArray(body.categories) ? (body.categories as PlanCategory[]) : []
      setState("plan", {
        source: body.source ?? { config: "", state: "" },
        target: body.target ?? { config: "", state: "" },
        categories,
      })
      const picked: Record<string, Record<string, boolean>> = {}
      for (const category of categories) {
        picked[category.id] = {}
        if (!category.available) continue
        for (const item of category.items ?? []) picked[category.id]![item.id] = true
      }
      setState("picked", picked)
      setState("expanded", {})
      setState("query", {})
    } catch (cause) {
      if (id !== requestId) return
      const message = cause instanceof Error ? cause.message : String(cause)
      setState("error", language.t("settings.kikicode.migrate.fetchError", { message }))
    } finally {
      if (id === requestId) setState("loading", false)
    }
  }

  onMount(() => {
    void fetchPlan()
  })

  const toggleCategory = (category: PlanCategory, checked: boolean) => {
    if (locked(category)) return
    for (const item of itemsOf(category)) setState("picked", category.id, item.id, checked)
    setState("error", undefined)
    setState("result", undefined)
  }

  const toggleItem = (category: PlanCategory, itemId: string, checked: boolean) => {
    if (state.busy) return
    setState("picked", category.id, itemId, checked)
    setState("error", undefined)
    setState("result", undefined)
  }

  const setAllItems = (category: PlanCategory, checked: boolean) => {
    if (state.busy) return
    for (const item of itemsOf(category)) setState("picked", category.id, item.id, checked)
    setState("error", undefined)
    setState("result", undefined)
  }

  const submit = async () => {
    const url = api.endpoint("/_kiki/migrate")
    if (!url || state.busy) return
    const selected = selectedCategories()
    if (selected.length === 0) return
    setState("busy", true)
    setState("error", undefined)
    setState("result", undefined)
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: api.headers(true),
        body: JSON.stringify({
          categories: selected.map((entry) => entry.category.id),
          items: Object.fromEntries(selected.map((entry) => [entry.category.id, entry.items.map((item) => item.id)])),
        }),
      })
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        categories?: MigrateResultCategory[]
        copied?: number
        overwritten?: number
        bytes?: number
        backup?: string
        plan?: MigratePlan
      }
      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      const result: MigrateResult = {
        categories: Array.isArray(body.categories) ? body.categories : [],
        copied: body.copied ?? 0,
        overwritten: body.overwritten ?? 0,
        bytes: body.bytes ?? 0,
        backup: body.backup,
      }
      setState("result", result)
      if (body.plan) setState("plan", body.plan)
      showToast({
        variant: "success",
        title: language.t("settings.kikicode.migrate.toast.success"),
        description: language.t("settings.kikicode.migrate.result.description", {
          files: result.copied,
          size: formatBytes(result.bytes),
          overwritten:
            result.overwritten > 0
              ? language.t("settings.kikicode.migrate.result.overwritten", {
                  count: result.overwritten,
                  path: result.backup ?? "",
                })
              : "",
        }),
      })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setState("error", message)
      showToast({
        variant: "error",
        title: language.t("settings.kikicode.migrate.toast.failed"),
        description: message,
      })
    } finally {
      setState("busy", false)
    }
  }

  const footerText = () => {
    if (state.result) return language.t("settings.kikicode.migrate.result.title")
    if (state.error && state.plan) return undefined
    if (state.loading) return language.t("settings.kikicode.migrate.loading")
    if (selectedCategories().length === 0) return language.t("settings.kikicode.migrate.footer.empty")
    return language.t("settings.kikicode.migrate.footer.description", {
      files: selectedSummary().files,
      categories: selectedSummary().categories,
    })
  }

  const summaryText = (category: PlanCategory) => {
    if (!available(category)) return language.t("settings.kikicode.migrate.unavailable")
    const items = itemsOf(category)
    const chosen = pickedCount(category)
    if (chosen === items.length) {
      return language.t("settings.kikicode.migrate.summary", {
        files: items.length,
        size: formatBytes(category.bytes),
      })
    }
    return language.t("settings.kikicode.migrate.summaryPartial", { selected: chosen, total: items.length })
  }

  const filteredItems = (category: PlanCategory) => {
    const query = (state.query[category.id] ?? "").trim().toLowerCase()
    const items = itemsOf(category)
    if (!query) return items
    return items.filter((item) => `${item.label} ${item.detail ?? ""} ${item.id}`.toLowerCase().includes(query))
  }

  return (
    <Dialog
      fit
      preventBackdropDismiss={state.busy}
      containerClass="!w-[min(calc(100vw_-_32px),600px)] !max-h-[calc(100vh_-_32px)]"
    >
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup
          title={language.t("settings.kikicode.migrate.dialog.title")}
          description={language.t("settings.kikicode.migrate.dialog.description")}
        />
      </DialogHeader>
      <DialogBody>
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-2">
          <Show
            when={state.plan}
            fallback={
              <Show
                when={!state.loading}
                fallback={
                  <div class="flex items-center justify-center gap-2 py-8 text-[13px] leading-5 text-v2-text-text-muted">
                    <Loader class="size-4" />
                    {language.t("settings.kikicode.migrate.loading")}
                  </div>
                }
              >
                <div class="flex flex-col items-start gap-3 px-1 py-4">
                  <div class="text-[13px] leading-5 text-v2-state-fg-danger">
                    {state.error ?? language.t("settings.kikicode.migrate.noServer")}
                  </div>
                  <Button variant="ghost-muted" onClick={() => void fetchPlan()}>
                    {language.t("settings.kikicode.retry")}
                  </Button>
                </div>
              </Show>
            }
          >
            {(plan) => (
              <>
                <div class="min-h-0 flex-1 overflow-y-auto px-1" data-scrollable>
                  <div class="flex flex-col gap-0.5 pb-3 text-[11px] leading-4 text-v2-text-text-muted [overflow-wrap:anywhere]">
                    <span>
                      {language.t("settings.kikicode.migrate.dialog.source", {
                        config: plan().source.config,
                        state: plan().source.state,
                      })}
                    </span>
                  </div>
                  <div class="flex flex-col">
                    <For each={plan().categories}>
                      {(category, index) => {
                        const keys = keyFor(category.id)
                        const title = keys ? language.t(keys.title) : category.id
                        const expanded = () => state.expanded[category.id] === true
                        const chosen = () => pickedCount(category)
                        return (
                          <div classList={{ "border-t border-v2-border-border-muted": index() > 0 }}>
                            <div
                              class="flex items-center justify-between gap-4 py-3"
                              classList={{ "cursor-pointer": !locked(category) }}
                              onClick={(event) => {
                                if (locked(category)) return
                                if (event.target instanceof Element && event.target.closest('[data-component="switch"]')) return
                                toggleCategory(category, !allPicked(category))
                              }}
                            >
                              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div class="text-[13px] font-[530] leading-4 tracking-[-0.04px] text-v2-text-text-base">
                                  {title}
                                </div>
                                <div class="text-[12.5px] font-[440] leading-[18px] text-v2-text-text-muted">
                                  {keys ? language.t(keys.description) : category.id}{" "}
                                  <span class="text-v2-text-text-faint">· {summaryText(category)}</span>
                                </div>
                                <Show when={available(category)}>
                                  <div class="mt-1 flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      data-action={`settings-kikicode-migrate-choose-${category.id}`}
                                      class="text-[11px] leading-4 text-v2-text-text-muted underline decoration-v2-border-border-strong underline-offset-2 hover:text-v2-text-text-base disabled:cursor-default disabled:no-underline disabled:opacity-50"
                                      disabled={state.busy}
                                      onClick={(event) => {
                                        event.stopPropagation()
                                        setState("expanded", category.id, !expanded())
                                      }}
                                    >
                                      {expanded()
                                        ? language.t("settings.kikicode.migrate.items.hide")
                                        : language.t("settings.kikicode.migrate.items.choose")}
                                    </button>
                                    <span class="text-[11px] leading-4 text-v2-text-text-faint">
                                      {language.t("settings.kikicode.migrate.items.count", {
                                        selected: chosen(),
                                        total: itemsOf(category).length,
                                      })}
                                    </span>
                                  </div>
                                </Show>
                              </div>
                              <div
                                data-action={`settings-kikicode-migrate-${category.id}`}
                                class="flex shrink-0 items-center self-center"
                              >
                                <Switch
                                  checked={allPicked(category)}
                                  disabled={locked(category)}
                                  onChange={(value) => toggleCategory(category, value)}
                                  hideLabel
                                >
                                  {title}
                                </Switch>
                              </div>
                            </div>
                            <Show when={available(category) && expanded()}>
                              <div
                                class="mb-3 rounded-[6px] border border-v2-border-border-muted bg-v2-background-bg-layer-02 p-2"
                                onClick={(event) => event.stopPropagation()}
                              >
                                <div class="mb-2 flex flex-wrap items-center gap-2">
                                  <Show when={itemsOf(category).length > 8}>
                                    <input
                                      type="search"
                                      class="min-w-[160px] flex-1 rounded-[5px] border border-v2-border-border-muted bg-v2-background-bg-base px-2 py-1 text-[12px] leading-4 text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint focus:border-v2-border-border-strong"
                                      placeholder={language.t("settings.kikicode.migrate.items.search")}
                                      aria-label={language.t("settings.kikicode.migrate.items.search")}
                                      value={state.query[category.id] ?? ""}
                                      onInput={(event) => setState("query", category.id, event.currentTarget.value)}
                                    />
                                  </Show>
                                  <div class="ml-auto flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      class="rounded-[4px] px-1.5 py-0.5 text-[11px] leading-4 text-v2-text-text-muted hover:bg-v2-background-bg-layer-03 hover:text-v2-text-text-base disabled:opacity-50"
                                      disabled={state.busy}
                                      onClick={() => setAllItems(category, true)}
                                    >
                                      {language.t("settings.kikicode.migrate.items.all")}
                                    </button>
                                    <button
                                      type="button"
                                      class="rounded-[4px] px-1.5 py-0.5 text-[11px] leading-4 text-v2-text-text-muted hover:bg-v2-background-bg-layer-03 hover:text-v2-text-text-base disabled:opacity-50"
                                      disabled={state.busy}
                                      onClick={() => setAllItems(category, false)}
                                    >
                                      {language.t("settings.kikicode.migrate.items.none")}
                                    </button>
                                  </div>
                                </div>
                                <div class="flex max-h-[220px] flex-col overflow-y-auto pr-1" data-scrollable>
                                  <For each={filteredItems(category)}>
                                    {(item) => (
                                      <label class="flex cursor-pointer items-center gap-2 rounded-[4px] px-1.5 py-1 text-[12px] leading-4 hover:bg-v2-background-bg-layer-03">
                                        <input
                                          type="checkbox"
                                          class="size-3.5 shrink-0"
                                          style={{ "accent-color": "var(--v2-background-bg-accent)" }}
                                          checked={pickedMap(category.id)[item.id] === true}
                                          disabled={state.busy}
                                          onChange={(event) => toggleItem(category, item.id, event.currentTarget.checked)}
                                        />
                                        <span class="min-w-0 flex-1 truncate text-v2-text-text-base" title={item.label}>
                                          {item.label}
                                        </span>
                                        <Show when={item.detail}>
                                          <span class="shrink-0 text-[11px] text-v2-text-text-muted">{item.detail}</span>
                                        </Show>
                                        <Show when={item.bytes !== undefined}>
                                          <span class="shrink-0 text-[11px] text-v2-text-text-faint">
                                            {formatBytes(item.bytes ?? 0)}
                                          </span>
                                        </Show>
                                      </label>
                                    )}
                                  </For>
                                  <Show when={filteredItems(category).length === 0}>
                                    <span class="px-1.5 py-2 text-[12px] text-v2-text-text-muted">
                                      {language.t("settings.kikicode.migrate.items.empty")}
                                    </span>
                                  </Show>
                                </div>
                              </div>
                            </Show>
                          </div>
                        )
                      }}
                    </For>
                  </div>
                  <Show when={state.result}>
                    {(result) => (
                      <div class="mt-3 rounded-[6px] bg-v2-background-bg-layer-02 px-3 py-2.5">
                        <div class="text-[13px] font-[530] leading-4 text-v2-text-text-base">
                          {language.t("settings.kikicode.migrate.result.title")}
                        </div>
                        <div class="mt-1 text-[12px] leading-[18px] text-v2-text-text-muted [overflow-wrap:anywhere]">
                          {language.t("settings.kikicode.migrate.result.description", {
                            files: result().copied,
                            size: formatBytes(result().bytes),
                            overwritten:
                              result().overwritten > 0
                                ? language.t("settings.kikicode.migrate.result.overwritten", {
                                    count: result().overwritten,
                                    path: result().backup ?? "",
                                  })
                                : "",
                          })}
                        </div>
                      </div>
                    )}
                  </Show>
                </div>
              </>
            )}
          </Show>
        </div>
      </DialogBody>
      <Show when={state.plan}>
        <DialogFooter>
          <div class="me-auto min-w-0 self-center text-[12px] leading-[18px] text-v2-text-text-muted [overflow-wrap:anywhere]">
            <Show when={state.error} fallback={<span>{footerText()}</span>}>
              {(message) => <span class="text-v2-state-fg-danger">{message()}</span>}
            </Show>
          </div>
          <Button
            variant="ghost-muted"
            class="shrink-0 whitespace-nowrap"
            disabled={state.busy}
            onClick={() => dialog.close()}
          >
            {state.result
              ? language.t("settings.kikicode.migrate.footer.close")
              : language.t("settings.kikicode.migrate.footer.cancel")}
          </Button>
          <Button
            data-action="settings-kikicode-migrate-submit"
            variant="neutral"
            class="shrink-0 whitespace-nowrap"
            disabled={state.busy || selectedCategories().length === 0}
            onClick={() => void submit()}
          >
            {state.busy
              ? language.t("settings.kikicode.migrate.footer.busy")
              : language.t("settings.kikicode.migrate.footer.submit")}
          </Button>
        </DialogFooter>
      </Show>
    </Dialog>
  )
}
