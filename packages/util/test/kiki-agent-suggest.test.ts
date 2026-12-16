import { describe, expect, test } from "bun:test"
import { KikiAgentSuggest } from "../src/kiki-agent-suggest.js"

const agents = [
  { id: "build", name: "Build" },
  { id: "plan", name: "Plan" },
  { id: "Kiki", name: "Kiki" },
  { id: "Unified-gh" },
  { id: "deepseek-v4.1-flash-1017-gh" },
  { id: "deepseek-v4.1-gh" },
  { id: "gemini-4-argon-gh" },
  { id: "gemini-4-hydrogen-gh" },
  { id: "gemini-4-neon-gh" },
  { id: "gemini-carbon-gh" },
  { id: "glm-5.3-flash-gh" },
  { id: "glm-5.3-gh" },
  { id: "glm-5.4-gh" },
  { id: "gpt-6.2-astra-gh" },
  { id: "gpt-6.2-sol-gh" },
  { id: "grok-4.7-gh" },
  { id: "opus-5.5-gh" },
  { id: "sonnet-5.5-gh" },
]

const ids = (items: { agent: { id: string } }[]) => items.map((item) => item.agent.id)

describe("KikiAgentSuggest", () => {
  test("pins Kiki and ranks glm-5.3-flash matches by closeness", () => {
    const result = KikiAgentSuggest.suggestAgents(agents, { providerID: "opencode-go", modelID: "glm-5.3-flash" })
    expect(ids(result.suggested)).toEqual(["Kiki", "glm-5.3-flash-gh", "glm-5.3-gh", "glm-5.4-gh"])
    expect(result.others.map((agent) => agent.id)).toEqual([
      "build",
      "plan",
      "Unified-gh",
      "deepseek-v4.1-flash-1017-gh",
      "deepseek-v4.1-gh",
      "gemini-4-argon-gh",
      "gemini-4-hydrogen-gh",
      "gemini-4-neon-gh",
      "gemini-carbon-gh",
      "gpt-6.2-astra-gh",
      "gpt-6.2-sol-gh",
      "grok-4.7-gh",
      "opus-5.5-gh",
      "sonnet-5.5-gh",
    ])
  })

  test("matches deepseek and gemini families", () => {
    expect(
      ids(
        KikiAgentSuggest.suggestAgents(agents, { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" }).suggested,
      ),
    ).toEqual(["Kiki", "deepseek-v4.1-flash-1017-gh", "deepseek-v4.1-gh"])

    const gemini = ids(
      KikiAgentSuggest.suggestAgents(agents, { providerID: "opencode-go", modelID: "gemini-4-argon" }).suggested,
    )
    expect(gemini[0]).toBe("Kiki")
    expect(gemini[1]).toBe("gemini-4-argon-gh")
    expect(new Set(gemini.slice(2))).toEqual(
      new Set(["gemini-4-hydrogen-gh", "gemini-4-neon-gh", "gemini-carbon-gh"]),
    )
  })

  test("suggests only Kiki when no agent family matches", () => {
    const result = KikiAgentSuggest.suggestAgents(agents, { providerID: "opencode-go", modelID: "hy4-flash-free" })
    expect(ids(result.suggested)).toEqual(["Kiki"])
    expect(result.others.map((agent) => agent.id)).not.toContain("Kiki")
  })

  test("respects the match limit after Kiki", () => {
    const result = KikiAgentSuggest.suggestAgents(agents, { modelID: "glm-5.3-flash" }, { limit: 1 })
    expect(ids(result.suggested)).toEqual(["Kiki", "glm-5.3-flash-gh"])
    expect(result.others.map((agent) => agent.id)).toContain("glm-5.3-gh")
  })

  test("uses the agent's explicit model as a fallback match", () => {
    const custom = [...agents, { id: "my-helper", model: { providerID: "opencode-go", id: "glm-5.3-flash" } }]
    const result = KikiAgentSuggest.suggestAgents(custom, { providerID: "opencode-go", modelID: "glm-5.3-flash" })
    expect(ids(result.suggested)).toContain("my-helper")
    // Name matches still outrank the explicit-model-only agent.
    expect(ids(result.suggested).indexOf("glm-5.3-gh")).toBeLessThan(ids(result.suggested).indexOf("my-helper"))
  })

  test("handles claude-style model names with a prefix word", () => {
    const model = { providerID: "anthropic", modelID: "claude-sonnet-5.5" }
    const result = KikiAgentSuggest.suggestAgents(agents, model)
    expect(ids(result.suggested)[1]).toBe("sonnet-5.5-gh")
    expect(ids(result.suggested)).not.toContain("opus-5.5-gh")
  })

  test("without a model only Kiki is suggested", () => {
    const result = KikiAgentSuggest.suggestAgents(agents, undefined)
    expect(ids(result.suggested)).toEqual(["Kiki"])
    expect(result.others).toHaveLength(agents.length - 1)
  })

  test("works without a Kiki agent present", () => {
    const result = KikiAgentSuggest.suggestAgents(
      agents.filter((agent) => agent.id !== "Kiki"),
      { modelID: "glm-5.3-flash" },
    )
    expect(ids(result.suggested)).toEqual(["glm-5.3-flash-gh", "glm-5.3-gh", "glm-5.4-gh"])
  })
})
