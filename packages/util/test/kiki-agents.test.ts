import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { KikiAgents } from "../src/kiki-agents.js"

const dirs: string[] = []
function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-agents-"))
  dirs.push(dir)
  return { dir, agents: KikiAgents.makeStore(path.join(dir, "config")) }
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("kiki agents store", () => {
  test("lists built-in agents and writes custom agents as markdown", () => {
    const { agents } = store()
    const initial = agents.describe()
    expect(initial.agents.map((agent) => agent.id)).toEqual(["build", "plan", "general", "explore"])
    expect(initial.agents.every((agent) => agent.builtin)).toBe(true)

    const saved = agents.save({
      id: "reviewer",
      description: "Reviews code changes",
      mode: "subagent",
      model: "deepseek/deepseek-chat",
      steps: 12,
      prompt: "Review the diff and report issues.",
      permissions: [
        { action: "*", resource: "*", effect: "deny" },
        { action: "read", resource: "*", effect: "allow" },
      ],
    })
    expect(saved.saved).toBe("reviewer")
    const custom = saved.agents.find((agent) => agent.id === "reviewer")!
    expect(custom.builtin).toBe(false)
    expect(custom.custom).toBe(true)
    expect(custom.mode).toBe("subagent")
    expect(custom.model).toBe("deepseek/deepseek-chat")
    expect(custom.steps).toBe(12)
    expect(custom.prompt).toContain("Review the diff")
    expect(custom.permissions).toEqual([
      { action: "*", resource: "*", effect: "deny" },
      { action: "read", resource: "*", effect: "allow" },
    ])
    const file = path.join(agents.dir, "reviewer.md")
    expect(fs.existsSync(file)).toBe(true)
    expect(fs.readFileSync(file, "utf8")).toContain("\nmode: subagent\n")
    expect(fs.readFileSync(file, "utf8")).toContain("Review the diff and report issues.")
  })

  test("rejects reserved, malformed and out-of-range drafts", () => {
    const { agents } = store()
    expect(() => agents.save({ id: "explore" })).toThrow("reserved")
    expect(() => agents.save({ id: "Bad Id!" })).toThrow("id must be")
    expect(() => agents.save({ id: "ok", model: "no-slash" })).toThrow("providerID/modelID")
    expect(() => agents.save({ id: "ok", steps: 0 })).toThrow("steps must be")
    expect(() => agents.save({ id: "ok", permissions: [{ action: "read", effect: "maybe" }] })).toThrow(
      "effect must be allow, ask or deny",
    )
    expect(agents.describe().agents.length).toBe(4)
  })

  test("disables and re-enables built-in agents without touching custom ones", () => {
    const { agents } = store()
    const disabled = agents.setBuiltinEnabled({ id: "explore", enabled: false })
    expect(disabled.agents.find((agent) => agent.id === "explore")!.disabled).toBe(true)
    expect(fs.readFileSync(path.join(agents.dir, "explore.md"), "utf8")).toContain("disabled: true")

    const enabled = agents.setBuiltinEnabled({ id: "explore", enabled: true })
    expect(enabled.agents.find((agent) => agent.id === "explore")!.disabled).toBe(false)
    expect(fs.existsSync(path.join(agents.dir, "explore.md"))).toBe(false)
    expect(() => agents.setBuiltinEnabled({ id: "explore", enabled: "yes" })).toThrow("enabled must be a boolean")
    expect(() => agents.setBuiltinEnabled({ id: "nope", enabled: false })).toThrow("unknown built-in agent")
  })

  test("removes custom agents and refuses to delete built-ins", () => {
    const { agents } = store()
    agents.save({ id: "helper", mode: "subagent", prompt: "Help." })
    expect(agents.remove("helper").agents.some((agent) => agent.id === "helper")).toBe(false)
    expect(() => agents.remove("build")).toThrow("built-in agents cannot be deleted")
  })
})
