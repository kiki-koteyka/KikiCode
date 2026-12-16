export * as KikiAgents from "./kiki-agents.js"

// KikiCode agent manager (Node side).
//
// OpenCode discovers agents from `AGENTS_DIR/*.md` markdown files under the
// global config root (`~/.config/kikicode/agents/<id>.md`) and reloads them on
// file changes. The Settings → KikiCode "Agents & subagents" UI talks to this
// store through `/_kiki/agents`: custom agents are created/edited/deleted here,
// built-in agents can be temporarily disabled (a `disabled: true` override is
// written; re-enabling removes it again).

import fs from "node:fs"
import path from "node:path"
import { Path } from "./global.js"

export type AgentMode = "subagent" | "primary" | "all"
export type AgentEffect = "allow" | "ask" | "deny"
export type AgentPermissionRule = { action: string; resource: string; effect: AgentEffect }

export type AgentInfo = {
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

type Builtin = {
  id: string
  name: string
  description: string
  mode: AgentMode
  hidden: boolean
}

export const Builtins: readonly Builtin[] = [
  {
    id: "build",
    name: "Build",
    description: "The default agent. Executes tools based on configured permissions.",
    mode: "primary",
    hidden: false,
  },
  {
    id: "plan",
    name: "Plan",
    description: "Read-only agent for exploring the codebase and planning work before implementation.",
    mode: "primary",
    hidden: false,
  },
  {
    id: "general",
    name: "General",
    description:
      "General-purpose agent for researching complex questions and executing multi-step tasks. Use this agent to execute multiple units of work in parallel.",
    mode: "subagent",
    hidden: false,
  },
  {
    id: "explore",
    name: "Explore",
    description:
      "Fast agent specialized for exploring codebases: find files by patterns, search code and answer questions about the codebase.",
    mode: "subagent",
    hidden: false,
  },
]

const BUILTIN_IDS = new Set(Builtins.map((item) => item.id))
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/
const MODEL_PATTERN = /^[^/#\s]+\/[^#\s]+(?:#[^#\s]+)?$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const MAX_PROMPT = 500_000
const MAX_DESCRIPTION = 2_000

function isBuiltin(id: string) {
  return BUILTIN_IDS.has(id)
}

function unquote(value: string) {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'")
  }
  return trimmed
}

type ParsedAgent = {
  description?: string
  mode?: AgentMode
  model?: string
  hidden?: boolean
  disabled?: boolean
  steps?: number
  color?: string
  permissions: AgentPermissionRule[]
  prompt: string
}

function parseAgentFile(raw: string): ParsedAgent {
  const text = raw.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n")
  const parsed: ParsedAgent = { permissions: [], prompt: "" }
  const match = text.match(/^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/)
  if (!match) {
    parsed.prompt = text.trim()
    return parsed
  }
  const head = match[1] ?? ""
  parsed.prompt = (match[2] ?? "").trim()
  let inPermissions = false
  let currentRule: Partial<AgentPermissionRule> | undefined
  const finishRule = () => {
    if (!currentRule) return
    const action = typeof currentRule.action === "string" ? currentRule.action.trim() : ""
    const effect = currentRule.effect
    if (action && (effect === "allow" || effect === "ask" || effect === "deny")) {
      parsed.permissions.push({
        action,
        resource: currentRule.resource?.trim() || "*",
        effect,
      })
    }
    currentRule = undefined
  }
  for (const line of head.split("\n")) {
    if (/^\s+-\s+/.test(line) || /^\s+[a-zA-Z_][a-zA-Z0-9_]*\s*:/.test(line)) {
      if (!inPermissions) continue
      const item = line.match(/^\s+-\s+([a-zA-Z_]+)\s*:\s*(.*)$/)
      if (item) {
        finishRule()
        currentRule = {}
        const key = item[1]!
        const value = unquote(item[2] ?? "")
        if (key === "action") currentRule.action = value
        else if (key === "resource") currentRule.resource = value
        else if (key === "effect") currentRule.effect = value as AgentEffect
        continue
      }
      const field = line.match(/^\s+([a-zA-Z_]+)\s*:\s*(.*)$/)
      if (field && currentRule) {
        const key = field[1]!
        const value = unquote(field[2] ?? "")
        if (key === "action") currentRule.action = value
        else if (key === "resource") currentRule.resource = value
        else if (key === "effect") currentRule.effect = value as AgentEffect
      }
      continue
    }
    finishRule()
    inPermissions = false
    const entry = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/)
    if (!entry) continue
    const key = entry[1]!
    const value = (entry[2] ?? "").trim()
    if (key === "permissions" && value === "") {
      inPermissions = true
      continue
    }
    if (key === "description") parsed.description = unquote(value)
    else if (key === "mode" && (value === "subagent" || value === "primary" || value === "all")) parsed.mode = value
    else if (key === "model" && value) parsed.model = unquote(value)
    else if (key === "hidden") parsed.hidden = value === "true"
    else if (key === "disabled") parsed.disabled = value === "true"
    else if (key === "steps") {
      const steps = Number(value)
      if (Number.isInteger(steps) && steps > 0) parsed.steps = steps
    } else if (key === "color" && COLOR_PATTERN.test(unquote(value))) parsed.color = unquote(value)
  }
  finishRule()
  return parsed
}

function serializeAgent(draft: {
  description: string
  mode: AgentMode
  model?: string
  hidden: boolean
  disabled: boolean
  steps?: number
  color?: string
  permissions: AgentPermissionRule[]
  prompt: string
}) {
  const lines = ["---"]
  if (draft.description) lines.push(`description: ${JSON.stringify(draft.description)}`)
  lines.push(`mode: ${draft.mode}`)
  if (draft.model) lines.push(`model: ${JSON.stringify(draft.model)}`)
  if (draft.hidden) lines.push("hidden: true")
  if (draft.disabled) lines.push("disabled: true")
  if (draft.steps) lines.push(`steps: ${draft.steps}`)
  if (draft.color) lines.push(`color: ${JSON.stringify(draft.color)}`)
  if (draft.permissions.length) {
    lines.push("permissions:")
    for (const rule of draft.permissions) {
      lines.push(`  - action: ${JSON.stringify(rule.action)}`)
      lines.push(`    resource: ${JSON.stringify(rule.resource)}`)
      lines.push(`    effect: ${rule.effect}`)
    }
  }
  lines.push("---", "")
  return lines.join("\n") + (draft.prompt.trim() ? `${draft.prompt.trim()}\n` : "")
}

function parsePermissions(raw: unknown): AgentPermissionRule[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new Error("permissions must be an array")
  if (raw.length > 200) throw new Error("too many permission rules (max 200)")
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`permission ${index + 1}: object required`)
    }
    const rule = item as Record<string, unknown>
    const action = typeof rule.action === "string" ? rule.action.trim() : ""
    if (!action || action.length > 80) throw new Error(`permission ${index + 1}: action is required`)
    const resource = typeof rule.resource === "string" && rule.resource.trim() ? rule.resource.trim() : "*"
    if (resource.length > 500) throw new Error(`permission ${index + 1}: resource is too long`)
    if (rule.effect !== "allow" && rule.effect !== "ask" && rule.effect !== "deny") {
      throw new Error(`permission ${index + 1}: effect must be allow, ask or deny`)
    }
    return { action, resource, effect: rule.effect }
  })
}

function validateDraft(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("agent object required")
  const raw = input as Record<string, unknown>
  const id = typeof raw.id === "string" ? raw.id.trim().toLowerCase() : ""
  if (!ID_PATTERN.test(id)) throw new Error("id must be 1-48 chars: lowercase letters, digits, _ or -")
  if (isBuiltin(id)) throw new Error(`agent id is reserved for a built-in agent: ${id}`)
  if (raw.description !== undefined && typeof raw.description !== "string") {
    throw new Error("description must be a string")
  }
  const description = typeof raw.description === "string" ? raw.description.trim() : ""
  if (description.length > MAX_DESCRIPTION) throw new Error(`description exceeds ${MAX_DESCRIPTION} characters`)
  let mode: AgentMode = "subagent"
  if (raw.mode !== undefined && raw.mode !== null && raw.mode !== "") {
    if (raw.mode !== "subagent" && raw.mode !== "primary" && raw.mode !== "all") {
      throw new Error("mode must be subagent, primary or all")
    }
    mode = raw.mode
  }
  let model: string | undefined
  if (raw.model !== undefined && raw.model !== null && raw.model !== "") {
    if (typeof raw.model !== "string") throw new Error("model must be a string")
    const value = raw.model.trim()
    if (value) {
      if (!MODEL_PATTERN.test(value)) throw new Error("model must look like providerID/modelID")
      model = value
    }
  }
  if (raw.hidden !== undefined && typeof raw.hidden !== "boolean") throw new Error("hidden must be a boolean")
  if (raw.disabled !== undefined && typeof raw.disabled !== "boolean") throw new Error("disabled must be a boolean")
  let steps: number | undefined
  if (raw.steps !== undefined && raw.steps !== null && raw.steps !== "") {
    const value = typeof raw.steps === "number" ? raw.steps : Number(raw.steps)
    if (!Number.isInteger(value) || value < 1 || value > 10_000) {
      throw new Error("steps must be an integer between 1 and 10000")
    }
    steps = value
  }
  let color: string | undefined
  if (raw.color !== undefined && raw.color !== null && raw.color !== "") {
    if (typeof raw.color !== "string" || !COLOR_PATTERN.test(raw.color)) {
      throw new Error("color must be a hex color like #aabbcc")
    }
    color = raw.color
  }
  if (raw.prompt !== undefined && typeof raw.prompt !== "string") throw new Error("prompt must be a string")
  const prompt = typeof raw.prompt === "string" ? raw.prompt : ""
  if (prompt.length > MAX_PROMPT) throw new Error(`prompt exceeds ${MAX_PROMPT} characters`)
  return {
    id,
    description,
    mode,
    model,
    hidden: raw.hidden === true,
    disabled: raw.disabled === true,
    steps,
    color,
    permissions: parsePermissions(raw.permissions),
    prompt,
  }
}

function writeAtomic(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, content, "utf8")
  fs.renameSync(temp, file)
}

export function makeStore(configDir?: string) {
  const dir = path.join(configDir ?? Path.config, "agents")

  function fileFor(id: string) {
    return path.join(dir, `${id}.md`)
  }

  function readFile(id: string): ParsedAgent | undefined {
    try {
      return parseAgentFile(fs.readFileSync(fileFor(id), "utf8"))
    } catch {
      return undefined
    }
  }

  function describe() {
    const agents: AgentInfo[] = []
    const known = new Set<string>()
    for (const builtin of Builtins) {
      known.add(builtin.id)
      const override = readFile(builtin.id)
      const filePath = override ? fileFor(builtin.id) : undefined
      agents.push({
        id: builtin.id,
        name: builtin.name,
        description: override?.description ?? builtin.description,
        mode: override?.mode ?? builtin.mode,
        ...(override?.model ? { model: override.model } : {}),
        hidden: override?.hidden ?? builtin.hidden,
        disabled: override?.disabled === true,
        ...(override?.steps ? { steps: override.steps } : {}),
        ...(override?.color ? { color: override.color } : {}),
        permissions: override?.permissions ?? [],
        prompt: override?.prompt ?? "",
        builtin: true,
        overridden: override !== undefined,
        custom: false,
        ...(filePath ? { filePath } : {}),
      })
    }
    let entries: string[] = []
    try {
      entries = fs.readdirSync(dir).filter((entry) => entry.toLowerCase().endsWith(".md")).sort()
    } catch {
      entries = []
    }
    for (const entry of entries) {
      const id = entry.slice(0, -3).toLowerCase()
      if (known.has(id) || !ID_PATTERN.test(id)) continue
      let parsed: ParsedAgent
      try {
        parsed = parseAgentFile(fs.readFileSync(path.join(dir, entry), "utf8"))
      } catch {
        continue
      }
      agents.push({
        id,
        name: id,
        description: parsed.description ?? "",
        mode: parsed.mode ?? "subagent",
        ...(parsed.model ? { model: parsed.model } : {}),
        hidden: parsed.hidden === true,
        disabled: parsed.disabled === true,
        ...(parsed.steps ? { steps: parsed.steps } : {}),
        ...(parsed.color ? { color: parsed.color } : {}),
        permissions: parsed.permissions,
        prompt: parsed.prompt,
        builtin: false,
        overridden: false,
        custom: true,
        filePath: path.join(dir, entry),
      })
    }
    return { dir, agents }
  }

  function save(input: unknown) {
    const draft = validateDraft(input)
    writeAtomic(fileFor(draft.id), serializeAgent(draft))
    return { saved: draft.id, ...describe() }
  }

  function remove(input: unknown) {
    const id = typeof input === "string" ? input.trim().toLowerCase() : ""
    if (isBuiltin(id)) throw new Error(`built-in agents cannot be deleted; disable them instead: ${id}`)
    if (!ID_PATTERN.test(id)) throw new Error("invalid agent id")
    try {
      fs.unlinkSync(fileFor(id))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    return { removed: id, ...describe() }
  }

  function setBuiltinEnabled(input: unknown) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("object required")
    const raw = input as Record<string, unknown>
    const id = typeof raw.id === "string" ? raw.id.trim().toLowerCase() : ""
    if (!isBuiltin(id)) throw new Error(`unknown built-in agent: ${id}`)
    if (typeof raw.enabled !== "boolean") throw new Error("enabled must be a boolean")
    const file = fileFor(id)
    let content = ""
    try {
      content = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n")
    } catch {
      content = ""
    }
    if (raw.enabled === false) {
      if (!content) {
        writeAtomic(file, "---\ndisabled: true\n---\n")
      } else if (/^---\n[\s\S]*?\n---/.test(content)) {
        const updated = content.includes("\ndisabled:")
          ? content.replace(/\ndisabled:\s*.*(?=\n)/, "\ndisabled: true")
          : content.replace(/\n---\n/, "\ndisabled: true\n---\n")
        writeAtomic(file, updated)
      } else {
        writeAtomic(file, `---\ndisabled: true\n---\n${content}`)
      }
    } else if (content) {
      const stripped = content
        .replace(/\ndisabled:\s*.*(?=\n)/g, "")
        .replace(/^---\ndisabled:\s*true\n---\s*$/m, "")
      const head = stripped.match(/^---\n([\s\S]*?)\n---/)
      const body = stripped.replace(/^---\n[\s\S]*?\n---\n?/, "").trim()
      if (!head || (!head[1]!.trim() && !body)) {
        try {
          fs.unlinkSync(file)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
        }
      } else {
        writeAtomic(file, stripped)
      }
    }
    return describe()
  }

  return { dir, fileFor, describe, save, remove, setBuiltinEnabled }
}

const defaultStore = makeStore()

export const describe = () => defaultStore.describe()
export const save = (input: unknown) => defaultStore.save(input)
export const remove = (input: unknown) => defaultStore.remove(input)
export const setBuiltinEnabled = (input: unknown) => defaultStore.setBuiltinEnabled(input)
