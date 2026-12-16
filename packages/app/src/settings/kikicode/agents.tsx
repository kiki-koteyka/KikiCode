import { For, Show, createEffect, createSignal, type JSX } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Select } from "@opencode/ui/select"
import { Switch } from "@opencode/ui/switch"
import { Textarea } from "@opencode/ui/textarea"
import { TextInput } from "@opencode/ui/text-input"
import { showToast } from "@opencode/ui/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { useKikiApi } from "@/kiki-api"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import "@/settings/settings.css"

type AgentEffect = "allow" | "ask" | "deny"
type AgentMode = "subagent" | "primary" | "all"
type AgentPermissionRule = { action: string; resource: string; effect: AgentEffect }

type AgentInfo = {
  id: string
  name: string
  description: string
  mode: AgentMode
  model?: string
  hidden: boolean
  disabled: boolean
  steps?: number
  color?: string
  permissions: AgentPermissionRule[]
  prompt: string
  builtin: boolean
  overridden: boolean
  custom: boolean
  filePath?: string
}

type AgentsResponse = {
  ok?: boolean
  dir?: string
  agents?: AgentInfo[]
  error?: string
}

type AgentDraft = {
  id: string
  description: string
  mode: AgentMode
  model: string
  steps: string
  prompt: string
  permissions: Record<string, AgentEffect | "">
  extraRules: AgentPermissionRule[]
  existing?: AgentInfo
}

const ACTIONS = [
  "*",
  "read",
  "edit",
  "write",
  "shell",
  "webfetch",
  "websearch",
  "subagent",
  "external_directory",
] as const

const MODES = ["subagent", "primary", "all"] as const
const EMPTY = ""

type Translate = ReturnType<typeof useLanguage>["t"]

function actionLabel(action: string, t: Translate) {
  switch (action) {
    case "*":
      return t("settings.kikicode.agents.permissions.action.*")
    case "read":
      return t("settings.kikicode.agents.permissions.action.read")
    case "edit":
      return t("settings.kikicode.agents.permissions.action.edit")
    case "write":
      return t("settings.kikicode.agents.permissions.action.write")
    case "shell":
      return t("settings.kikicode.agents.permissions.action.shell")
    case "webfetch":
      return t("settings.kikicode.agents.permissions.action.webfetch")
    case "websearch":
      return t("settings.kikicode.agents.permissions.action.websearch")
    case "subagent":
      return t("settings.kikicode.agents.permissions.action.subagent")
    case "external_directory":
      return t("settings.kikicode.agents.permissions.action.external_directory")
    default:
      return action
  }
}

function modeLabel(mode: AgentMode, t: Translate) {
  if (mode === "primary") return t("settings.kikicode.agents.mode.primary")
  if (mode === "all") return t("settings.kikicode.agents.mode.all")
  return t("settings.kikicode.agents.mode.subagent")
}

function effectLabel(value: string, t: Translate) {
  if (value === "allow") return t("settings.kikicode.agents.permissions.allow")
  if (value === "ask") return t("settings.kikicode.agents.permissions.ask")
  if (value === "deny") return t("settings.kikicode.agents.permissions.deny")
  return t("settings.kikicode.agents.permissions.inherit")
}

function newDraft(): AgentDraft {
  return {
    id: "",
    description: "",
    mode: "subagent",
    model: "",
    steps: "",
    prompt: "",
    permissions: {},
    extraRules: [],
  }
}

function draftFromAgent(agent: AgentInfo): AgentDraft {
  const permissions: Record<string, AgentEffect | ""> = {}
  const extraRules: AgentPermissionRule[] = []
  for (const rule of agent.permissions) {
    if (rule.resource === "*" && (ACTIONS as readonly string[]).includes(rule.action) && !(rule.action in permissions)) {
      permissions[rule.action] = rule.effect
    } else {
      extraRules.push(rule)
    }
  }
  return {
    id: agent.id,
    description: agent.description,
    mode: agent.mode,
    model: agent.model ?? "",
    steps: agent.steps ? String(agent.steps) : "",
    prompt: agent.prompt,
    permissions,
    extraRules,
    existing: agent,
  }
}

// Agents & subagents manager. Custom agents are persisted as native OpenCode
// agent markdown files in `<config>/agents/<id>.md` (the config watcher reloads
// them into Agent.Service automatically). Built-in agents are listed with an
// enable switch that writes/removes a minimal override file.
export function KikiAgentsSettings() {
  const language = useLanguage()
  const api = useKikiApi()
  const [dir, setDir] = createSignal("")
  const [agents, setAgents] = createSignal<AgentInfo[]>()
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const [editing, setEditing] = createSignal<string>()
  const [draft, setDraft] = createSignal<AgentDraft>()
  const [confirmDelete, setConfirmDelete] = createSignal<string>()

  const apply = (body: AgentsResponse) => {
    if (typeof body.dir === "string") setDir(body.dir)
    if (Array.isArray(body.agents)) setAgents(body.agents)
  }

  const refresh = async () => {
    const url = api.endpoint("/_kiki/agents")
    if (!url) return
    try {
      const response = await fetch(url, { headers: api.headers() })
      if (!response.ok) return
      const body = (await response.json()) as AgentsResponse
      if (body.ok) apply(body)
    } catch {
      // Server may still be starting; the next connection change retries.
    }
  }

  let lastKey = ""
  createEffect(() => {
    const key = api.key()
    if (key === lastKey) return
    lastKey = key
    void refresh()
  })

  const updateDraft = (patch: Partial<AgentDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current))
  }

  const updatePermission = (action: string, effect: AgentEffect | "") => {
    setDraft((current) =>
      current ? { ...current, permissions: { ...current.permissions, [action]: effect } } : current,
    )
  }

  const closeEditor = () => {
    setEditing(undefined)
    setDraft(undefined)
    setError(undefined)
  }

  const openNew = () => {
    setDraft(newDraft())
    setConfirmDelete(undefined)
    setError(undefined)
    setEditing("__new__")
  }

  const openEdit = (agent: AgentInfo) => {
    if (editing() === agent.id) return closeEditor()
    setDraft(draftFromAgent(agent))
    setConfirmDelete(undefined)
    setError(undefined)
    setEditing(agent.id)
  }

  const post = async (path: string, body: Record<string, unknown>) => {
    const url = api.endpoint(path)
    if (!url) throw new Error("No server connection")
    const response = await fetch(url, {
      method: "POST",
      headers: api.headers(true),
      body: JSON.stringify(body),
    })
    const payload = (await response.json().catch(() => ({}))) as AgentsResponse
    if (!response.ok || payload.ok === false) throw new Error(payload.error ?? `HTTP ${response.status}`)
    apply(payload)
    return payload
  }

  const toggleBuiltin = async (agent: AgentInfo, enabled: boolean) => {
    if (busy()) return
    setBusy(true)
    setError(undefined)
    try {
      await post("/_kiki/agents/builtin", { id: agent.id, enabled })
      showToast({
        variant: "success",
        title: enabled
          ? language.t("settings.kikicode.agents.builtinEnabled", { name: agent.name })
          : language.t("settings.kikicode.agents.builtinDisabled", { name: agent.name }),
      })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
      showToast({ variant: "error", title: language.t("common.requestFailed"), description: message })
    } finally {
      setBusy(false)
    }
  }

  const removeAgent = async (id: string) => {
    if (busy()) return
    setBusy(true)
    setError(undefined)
    try {
      await post("/_kiki/agents/remove", { id })
      setConfirmDelete(undefined)
      if (editing() === id) closeEditor()
      showToast({ variant: "success", title: language.t("settings.kikicode.agents.removed", { id }) })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
      showToast({ variant: "error", title: language.t("common.requestFailed"), description: message })
    } finally {
      setBusy(false)
    }
  }

  const saveDraft = async () => {
    const current = draft()
    if (!current) return
    setError(undefined)
    if (!current.id.trim()) {
      setError(language.t("settings.kikicode.agents.error.required"))
      return
    }
    const permissions: AgentPermissionRule[] = [
      ...ACTIONS.filter((action) => current.permissions[action]).map((action) => ({
        action,
        resource: "*",
        effect: current.permissions[action] as AgentEffect,
      })),
      ...current.extraRules,
    ]
    const body: Record<string, unknown> = {
      id: current.id.trim().toLowerCase(),
      description: current.description.trim(),
      mode: current.mode,
      model: current.model.trim() || null,
      hidden: current.existing?.hidden ?? false,
      disabled: current.existing?.disabled ?? false,
      steps: current.steps.trim() === "" ? null : Number(current.steps),
      prompt: current.prompt,
      permissions,
    }
    if (current.existing?.color) body.color = current.existing.color
    setBusy(true)
    try {
      await post("/_kiki/agents", body)
      const saved = String(body.id)
      closeEditor()
      showToast({ variant: "success", title: language.t("settings.kikicode.agents.saved", { id: saved }) })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  const editorRows = (): JSX.Element => {
    const current = () => draft()
    const existing = () => current()?.existing
    return (
      <>
        <SettingsRow
          title={
            existing()
              ? language.t("settings.kikicode.agents.edit.title", { id: existing()!.id })
              : language.t("settings.kikicode.agents.new.title")
          }
          description={
            existing()?.filePath
              ? language.t("settings.kikicode.agents.edit.description", { file: existing()!.filePath! })
              : language.t("settings.kikicode.agents.new.description")
          }
        >
          <span class="text-11-regular text-v2-text-text-muted">
            {existing() ? modeLabel(existing()!.mode, language.t) : dir()}
          </span>
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.field.id.title")}
          description={language.t("settings.kikicode.agents.field.id.description")}
        >
          <div class="w-full sm:w-[240px]">
            <TextInput
              data-action="settings-kikicode-agent-id"
              value={current()?.id ?? ""}
              disabled={existing() !== undefined || busy()}
              placeholder={language.t("settings.kikicode.agents.field.id.placeholder")}
              onInput={(event) => updateDraft({ id: event.currentTarget.value })}
              spellcheck={false}
              autocomplete="off"
              aria-label={language.t("settings.kikicode.agents.field.id.title")}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.field.description.title")}
          description={language.t("settings.kikicode.agents.field.description.description")}
        >
          <div class="w-full sm:w-[320px]">
            <TextInput
              data-action="settings-kikicode-agent-description"
              value={current()?.description ?? ""}
              placeholder={language.t("settings.kikicode.agents.field.description.placeholder")}
              onInput={(event) => updateDraft({ description: event.currentTarget.value })}
              spellcheck={false}
              autocomplete="off"
              aria-label={language.t("settings.kikicode.agents.field.description.title")}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.field.mode.title")}
          description={language.t("settings.kikicode.agents.field.mode.description")}
        >
          <Select
            data-action="settings-kikicode-agent-mode"
            options={[...MODES]}
            current={current()?.mode ?? "subagent"}
            label={(value) => modeLabel(value as AgentMode, language.t)}
            onSelect={(value) => value && updateDraft({ mode: value as AgentMode })}
            placement="bottom-end"
            gutter={6}
          />
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.field.model.title")}
          description={language.t("settings.kikicode.agents.field.model.description")}
        >
          <div class="w-full sm:w-[240px]">
            <TextInput
              data-action="settings-kikicode-agent-model"
              value={current()?.model ?? ""}
              placeholder={language.t("settings.kikicode.agents.field.model.placeholder")}
              onInput={(event) => updateDraft({ model: event.currentTarget.value })}
              spellcheck={false}
              autocomplete="off"
              aria-label={language.t("settings.kikicode.agents.field.model.title")}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.field.steps.title")}
          description={language.t("settings.kikicode.agents.field.steps.description")}
        >
          <div class="w-full sm:w-[140px]">
            <TextInput
              data-action="settings-kikicode-agent-steps"
              value={current()?.steps ?? ""}
              placeholder={language.t("settings.kikicode.agents.field.steps.placeholder")}
              inputmode="numeric"
              onInput={(event) => updateDraft({ steps: event.currentTarget.value })}
              spellcheck={false}
              autocomplete="off"
              numeric
              aria-label={language.t("settings.kikicode.agents.field.steps.title")}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.field.prompt.title")}
          description={language.t("settings.kikicode.agents.field.prompt.description")}
          align="start"
        >
          <div class="w-full">
            <Textarea
              class="!w-full [&_[data-slot=textarea-v2-textarea]]:min-h-[160px] [&_[data-slot=textarea-v2-textarea]]:font-mono [&_[data-slot=textarea-v2-textarea]]:text-[12px]"
              rows={8}
              value={current()?.prompt ?? ""}
              placeholder={language.t("settings.kikicode.agents.field.prompt.placeholder")}
              aria-label={language.t("settings.kikicode.agents.field.prompt.title")}
              spellcheck={false}
              disabled={busy()}
              onInput={(event) => updateDraft({ prompt: event.currentTarget.value })}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title={language.t("settings.kikicode.agents.permissions.title")}
          description={language.t("settings.kikicode.agents.permissions.description")}
        >
          <span class="text-11-regular text-v2-text-text-muted">
            {existing() ? existing()!.id : current()?.id ?? ""}
          </span>
        </SettingsRow>
        <For each={ACTIONS}>
          {(action) => (
            <SettingsRow title={actionLabel(action, language.t)} description="">
              <Select
                data-action={`settings-kikicode-agent-permission-${action}`}
                options={[EMPTY, "allow", "ask", "deny"]}
                current={draft()?.permissions[action] ?? EMPTY}
                label={(value) => effectLabel(value ?? "", language.t)}
                onSelect={(value) => updatePermission(action, (value ?? EMPTY) as AgentEffect | "")}
                placement="bottom-end"
                gutter={6}
              />
            </SettingsRow>
          )}
        </For>
        <SettingsRow
          title={language.t("settings.kikicode.agents.save")}
          description={existing()?.filePath ?? dir()}
        >
          <div class="flex flex-wrap items-center justify-end gap-2">
            <Button variant="ghost-muted" size="small" disabled={busy()} onClick={closeEditor}>
              {language.t("settings.kikicode.agents.cancel")}
            </Button>
            <Button
              data-action="settings-kikicode-agent-save"
              variant="neutral"
              size="small"
              disabled={busy()}
              onClick={() => void saveDraft()}
            >
              {busy() ? language.t("settings.kikicode.agents.saving") : language.t("settings.kikicode.agents.save")}
            </Button>
          </div>
        </SettingsRow>
      </>
    )
  }

  return (
    <div class="settings-section">
      <div class="settings-section-title">{language.t("settings.kikicode.agents.section")}</div>
      <Show when={error()}>
        {(message) => (
          <div class="rounded-[6px] border border-v2-border-border-muted bg-v2-state-bg-danger/10 px-3 py-2 text-[12px] text-v2-state-fg-danger">
            {message()}
          </div>
        )}
      </Show>
      <Show
        when={agents()}
        fallback={
          <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.kikicode.loading")}</span>
        }
      >
        {(list) => {
          const builtin = () => list().filter((agent) => agent.builtin)
          const custom = () => list().filter((agent) => agent.custom)
          return (
            <>
              <div class="text-[12px] text-v2-text-text-muted">
                {language.t("settings.kikicode.agents.description", { dir: dir() })}
              </div>
              <SettingsList>
                <SettingsRow
                  title={language.t("settings.kikicode.agents.builtin.title")}
                  description={language.t("settings.kikicode.agents.builtin.description")}
                >
                  <span />
                </SettingsRow>
                <For each={builtin()}>
                  {(agent) => (
                    <SettingsRow
                      title={`${agent.name} · ${agent.id}`}
                      description={`${agent.description} · ${modeLabel(agent.mode, language.t)}`}
                    >
                      <div data-action={`settings-kikicode-agent-builtin-${agent.id}`}>
                        <Switch
                          checked={!agent.disabled}
                          onChange={(checked) => void toggleBuiltin(agent, checked)}
                          disabled={busy()}
                          hideLabel
                        >
                          {agent.name}
                        </Switch>
                      </div>
                    </SettingsRow>
                  )}
                </For>
              </SettingsList>
              <SettingsList>
                <SettingsRow
                  title={language.t("settings.kikicode.agents.custom.title")}
                  description={language.t("settings.kikicode.agents.custom.empty")}
                >
                  <Button
                    data-action="settings-kikicode-agent-new"
                    variant="ghost-muted"
                    size="small"
                    icon="plus"
                    disabled={busy()}
                    onClick={openNew}
                  >
                    {language.t("settings.kikicode.agents.new.action")}
                  </Button>
                </SettingsRow>
                <For each={custom()}>
                  {(agent) => (
                    <>
                      <SettingsRow
                        title={`${agent.id} · ${modeLabel(agent.mode, language.t)}`}
                        description={
                          [agent.description, agent.model].filter(Boolean).join(" · ") ||
                          modeLabel(agent.mode, language.t)
                        }
                      >
                        <div class="flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            data-action={`settings-kikicode-agent-edit-${agent.id}`}
                            variant="ghost-muted"
                            size="small"
                            disabled={busy() || editing() === "__new__"}
                            onClick={() => openEdit(agent)}
                          >
                            {editing() === agent.id
                              ? language.t("settings.kikicode.agents.cancel")
                              : language.t("settings.kikicode.agents.edit")}
                          </Button>
                          <Show
                            when={confirmDelete() === agent.id}
                            fallback={
                              <Button
                                data-action={`settings-kikicode-agent-delete-${agent.id}`}
                                variant="ghost-muted"
                                size="small"
                                disabled={busy() || editing() !== undefined}
                                onClick={() => setConfirmDelete(agent.id)}
                              >
                                {language.t("settings.kikicode.agents.delete")}
                              </Button>
                            }
                          >
                            <Button
                              data-action={`settings-kikicode-agent-delete-confirm-${agent.id}`}
                              variant="ghost-muted"
                              size="small"
                              class="text-v2-state-fg-danger"
                              disabled={busy()}
                              onClick={() => void removeAgent(agent.id)}
                            >
                              {language.t("settings.kikicode.agents.confirmDelete")}
                            </Button>
                            <Button
                              variant="ghost-muted"
                              size="small"
                              disabled={busy()}
                              onClick={() => setConfirmDelete(undefined)}
                            >
                              {language.t("settings.kikicode.agents.cancel")}
                            </Button>
                          </Show>
                        </div>
                      </SettingsRow>
                      <Show when={editing() === agent.id && draft()}>{editorRows()}</Show>
                    </>
                  )}
                </For>
                <Show when={editing() === "__new__" && draft()}>{editorRows()}</Show>
              </SettingsList>
            </>
          )
        }}
      </Show>
    </div>
  )
}
