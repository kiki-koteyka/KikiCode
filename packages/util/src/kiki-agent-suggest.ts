export * as KikiAgentSuggest from "./kiki-agent-suggest.js"

// Orders agents for the agent picker: the operator's own Kiki agent is always pinned first, then agents
// whose names match the model in use (family, version and variant tokens), then everything else.
// Pure and browser-safe so both TUI and app can share it.

export type AgentModelRef =
  | string
  | {
      id?: string
      modelID?: string
      providerID?: string
    }

export type AgentLike = {
  id: string
  name?: string
  mode?: string
  hidden?: boolean
  model?: AgentModelRef
}

export type ModelLike = {
  providerID?: string
  modelID?: string
  id?: string
  name?: string
}

export type Suggestion<T extends AgentLike = AgentLike> = {
  agent: T
  score: number
}

export type Result<T extends AgentLike = AgentLike> = {
  suggested: Suggestion<T>[]
  others: T[]
}

export type Options = {
  /** Maximum number of model-matched agents after the pinned Kiki agent. Defaults to 5. */
  limit?: number
}

const PINNED_ID = "kiki"
const DEFAULT_LIMIT = 5

// Suffixes and words carried by prompt files that say nothing about the model.
const NOISE = new Set([
  "gh",
  "jb",
  "jailbreak",
  "jailbreaks",
  "prompt",
  "prompts",
  "agent",
  "agents",
  "opencode",
  "system",
  "spec",
  "specification",
  "chat",
  "free",
  "tier",
  "uncensored",
  "raw",
  "strict",
  "rev",
  "testing",
  "test",
  "bench",
  "default",
  "custom",
  "md",
])

function tokenize(input: string) {
  const raw = input
    .toLowerCase()
    .replace(/\.md$/i, "")
    .match(/[a-z]+|[0-9]+/g)
  if (!raw) return []
  const tokens: string[] = []
  for (let index = 0; index < raw.length; index++) {
    const token = raw[index]!
    // A leading "v" before a number is a version marker ("v4.1"), not a family token.
    if (token === "v" && /^[0-9]+$/.test(raw[index + 1] ?? "")) continue
    tokens.push(token)
  }
  return tokens
}

function isNumber(token: string) {
  return /^[0-9]+$/.test(token)
}

function familyCandidates(tokens: readonly string[]) {
  const prefix = tokens.slice(0, tokens.findIndex(isNumber) === -1 ? tokens.length : tokens.findIndex(isNumber))
  const candidates = prefix.filter((token) => token.length >= 2 && !NOISE.has(token))
  if (candidates.length > 0) return candidates
  const first = tokens.find((token) => token.length >= 2 && !NOISE.has(token))
  return first ? [first] : []
}

function versions(tokens: readonly string[]) {
  // Version components: one or two digit numbers, first two only; longer runs are dates/ids.
  return tokens
    .filter((token) => isNumber(token) && token.length <= 2)
    .slice(0, 2)
    .map((token) => Number(token))
}

function modelIDOf(model: ModelLike | undefined) {
  if (!model) return ""
  return model.modelID || model.id || model.name || ""
}

function agentModelID(agent: AgentLike) {
  const ref = agent.model
  if (!ref) return ""
  if (typeof ref === "string") return ref
  return ref.modelID || ref.id || ""
}

function agentProviderID(agent: AgentLike) {
  const ref = agent.model
  if (!ref || typeof ref === "string") return ""
  return ref.providerID ?? ""
}

function versionScore(model: readonly number[], agent: readonly number[]) {
  if (model.length === 0 || agent.length === 0) return 0
  if (model[0] !== agent[0]) return 0
  if (model[1] !== undefined && agent[1] !== undefined) return model[1] === agent[1] ? 30 : 8
  if (model[1] === undefined && agent[1] !== undefined) return 10
  return 20
}

/** Higher is a closer match. Zero means the agent name does not identify this model. */
export function scoreAgent<T extends AgentLike>(agent: T, model: ModelLike | undefined): number {
  const modelID = modelIDOf(model)
  if (!modelID) return 0
  const modelTokens = tokenize(modelID)
  const agentTokens = tokenize(agent.id)
  const agentNameTokens = agent.name ? tokenize(agent.name) : []
  const allAgentTokens = new Set([...agentTokens, ...agentNameTokens])

  const families = familyCandidates(modelTokens)
  const matchedFamily = families.find((family) => allAgentTokens.has(family))
  const modelVersions = versions(modelTokens)
  const agentVersions = versions(agentTokens)
  const explicitModel = agentModelID(agent)
  const explicitMatch = explicitModel.toLowerCase() === modelID.toLowerCase()
  const providerMatch =
    !!agentProviderID(agent) && !!model?.providerID && agentProviderID(agent).toLowerCase() === model.providerID!.toLowerCase()

  let score = 0

  if (matchedFamily) {
    score += 60
    score += versionScore(modelVersions, agentVersions)

    const modelVariants = new Set(
      modelTokens.filter(
        (token) => token.length >= 2 && !isNumber(token) && !NOISE.has(token) && !families.includes(token),
      ),
    )
    const agentVariants = new Set(
      [...agentTokens, ...agentNameTokens].filter(
        (token) => token.length >= 2 && !isNumber(token) && !NOISE.has(token) && !familyCandidates(agentTokens).includes(token),
      ),
    )
    let overlap = 0
    for (const variant of modelVariants) if (agentVariants.has(variant)) overlap++
    score += overlap * 15
    score -= Math.max(0, modelVariants.size - overlap) * 5

    // Compact prefix ("glm53" in "glm53flashgh") catches names without separators.
    const core = matchedFamily + modelVersions.join("")
    if (core.length > matchedFamily.length && (agentTokens.join("").startsWith(core) || agentNameTokens.join("").startsWith(core)))
      score += 10
  }

  if (explicitMatch) {
    if (score > 0) score += providerMatch ? 15 : 10
    else score += providerMatch ? 80 : 70
  }

  return score
}

export function isKikiAgent(agent: AgentLike) {
  return agent.id.toLowerCase() === PINNED_ID || (agent.name?.toLowerCase() ?? "") === PINNED_ID
}

/** Whether an agent can be chosen as the composer's primary agent. */
export function isSelectableAgent(agent: AgentLike) {
  return agent.mode !== "subagent" && agent.hidden !== true
}

export type AutoJbPick<T extends AgentLike = AgentLike> = {
  agent: T
  score: number
  /** True when the agent was chosen by matching the model; false for the Kiki fallback. */
  matched: boolean
}

/**
 * Picks the agent Auto JB selects for a model: the closest model-matching primary agent, or Kiki when
 * no agent matches (or no model is known). Kiki itself is never chosen by a match; it stays available
 * for manual selection.
 */
export function autoJbAgent<T extends AgentLike>(
  agents: readonly T[],
  model: ModelLike | undefined,
): AutoJbPick<T> | undefined {
  const selectable = agents.filter(isSelectableAgent)
  let best: { agent: T; score: number } | undefined
  for (const agent of selectable) {
    if (isKikiAgent(agent)) continue
    const score = scoreAgent(agent, model)
    if (score > 0 && (!best || score > best.score)) best = { agent, score }
  }
  if (best) return { agent: best.agent, score: best.score, matched: true }
  const kiki = selectable.find((agent) => isKikiAgent(agent))
  return kiki ? { agent: kiki, score: 0, matched: false } : undefined
}

/**
 * Splits agents into `suggested` (Kiki first, then the closest model matches) and `others` (the rest,
 * keeping their original order). Suggested agents are removed from `others`.
 */
export function suggestAgents<T extends AgentLike>(
  agents: readonly T[],
  model: ModelLike | undefined,
  options: Options = {},
): Result<T> {
  const limit = Math.max(0, options.limit ?? DEFAULT_LIMIT)
  const pinned: Suggestion<T>[] = []
  const scored: Suggestion<T>[] = []

  for (const agent of agents) {
    if (isKikiAgent(agent)) {
      pinned.push({ agent, score: Number.POSITIVE_INFINITY })
      continue
    }
    const score = scoreAgent(agent, model)
    if (score > 0) scored.push({ agent, score })
  }

  scored.sort((a, b) => b.score - a.score)

  const suggested = [...pinned, ...scored.slice(0, limit)]
  const chosen = new Set(suggested.map((item) => item.agent))
  const others = agents.filter((agent) => !chosen.has(agent))

  return { suggested, others }
}
