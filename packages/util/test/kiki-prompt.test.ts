import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { KikiPrompt } from "../src/kiki-prompt.js"

const dirs: string[] = []
function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-prompt-"))
  dirs.push(dir)
  return { dir, s: KikiPrompt.makeStore(dir) }
}

function promptFile(dir: string, name: string, text: string) {
  fs.mkdirSync(path.join(dir, "prompts"), { recursive: true })
  fs.writeFileSync(path.join(dir, "prompts", name), text, "utf8")
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("kiki prompt store", () => {
  test("defaults to disabled, Kiki Spec global and auto model profile", () => {
    const { s } = store()
    expect(s.enabled()).toBe(false)
    expect(s.globalSelection()).toBe("kiki-spec")
    expect(s.modelSelection()).toBe("auto")
    const resolved = s.resolve({ providerID: "nexus", modelID: "deepseek-flash" })
    expect(resolved.source).toBe("profile:kiki-spec")
    expect(resolved.text).toContain("Kiki Operating Specification")
    expect(resolved.profiles.map((profile) => profile.id)).toEqual(["kiki-spec"])
    const described = s.describe({ providerID: "nexus", modelID: "deepseek-flash" })
    expect(described).toMatchObject({
      enabled: false,
      global: "kiki-spec",
      model: "auto",
      resolved: "profile:kiki-spec",
    })
    expect(described.modelProfile).toBeUndefined()
  })

  test("global profile plus auto model profile resolve in order and deduplicate", () => {
    const { dir, s } = store()
    promptFile(dir, "rules.md", "---\nid: rules\nname: Rules\n---\n\nrules block\n")
    promptFile(
      dir,
      "ds.md",
      "---\nid: deepseek\ndescription: DS tuned\nscope: model\nmatch: deepseek, glm\n---\n\nv1 deepseek set\n",
    )
    promptFile(
      dir,
      "ds-flash.md",
      "---\nid: deepseek-flash\nname: DS Flash\nscope: model\nmatch: deepseek-flash\n---\n\ndeepseek flash set\n",
    )

    s.setGlobal("rules")
    s.setModel("auto")
    expect(s.resolve({ providerID: "nexus", modelID: "deepseek-flash" }).profiles.map((p) => p.id)).toEqual([
      "rules",
      "deepseek-flash",
    ])
    expect(s.resolve({ providerID: "nexus", modelID: "deepseek-flash" }).source).toBe(
      "profile:rules+deepseek-flash",
    )
    expect(s.resolve({ providerID: "nexus", modelID: "deepseek-flash" }).text.endsWith("deepseek flash set")).toBe(true)
    expect(s.resolve({ providerID: "nexus", modelID: "glm-5.3" }).source).toBe("profile:rules+deepseek")
    expect(s.resolve({ providerID: "other", modelID: "x" }).source).toBe("profile:rules")

    // Same profile in both slots is included once.
    s.setGlobal("deepseek")
    s.setModel("deepseek")
    expect(s.resolve().profiles.map((p) => p.id)).toEqual(["deepseek"])

    // none and manual model choices work independently of the model.
    s.setGlobal("rules")
    s.setModel("none")
    expect(s.resolve({ providerID: "nexus", modelID: "deepseek-flash" }).source).toBe("profile:rules")
    s.setModel("kiki-spec")
    expect(s.resolve({ providerID: "nexus", modelID: "deepseek-flash" }).source).toBe("profile:rules+kiki-spec")

    // Files are re-read on every request, so edits apply live.
    fs.writeFileSync(
      path.join(dir, "prompts", "ds.md"),
      "---\nid: deepseek\nscope: model\nmatch: deepseek, glm\n---\n\nv2 deepseek set\n",
      "utf8",
    )
    s.setModel("auto")
    expect(s.resolve({ providerID: "nexus", modelID: "glm-5.3" }).text.endsWith("v2 deepseek set")).toBe(true)

    expect(() => s.setGlobal("nope")).toThrow("unknown profile")
    expect(() => s.setModel("nope")).toThrow("unknown profile")
    expect(() => s.setGlobal("auto")).toThrow("unknown profile")
  })

  test("toggles and legacy prompt.json fields map to global + auto without custom text", () => {
    const { dir, s } = store()
    promptFile(dir, "rules.md", "---\nid: rules\n---\n\nrules block\n")
    fs.writeFileSync(
      path.join(dir, "prompt.json"),
      JSON.stringify({ enabled: true, profile: "rules", extra: ["kiki-spec"], content: "old custom" }),
      "utf8",
    )
    expect(s.enabled()).toBe(true)
    expect(s.globalSelection()).toBe("rules")
    expect(s.modelSelection()).toBe("auto")
    expect(s.resolve().source).toBe("profile:rules")
    expect(s.resolve().text).not.toContain("old custom")

    s.setModel("none")
    const stored = JSON.parse(fs.readFileSync(path.join(dir, "prompt.json"), "utf8")) as Record<string, unknown>
    expect(stored).toEqual({ enabled: true, global: "rules", model: "none" })
  })

  test("auto falls back to the closest model profile when no token matches", () => {
    const { dir, s } = store()
    promptFile(
      dir,
      "ds.md",
      "---\nid: ds\nname: DeepSeek 4.1 Flash\nscope: model\nmatch: deepseek-v4-1-flash\n---\n\ndeepseek tuned\n",
    )
    promptFile(dir, "glm.md", "---\nid: glm\nname: GLM-5.3 Flash\nscope: model\nmatch: glm-5-3-flash\n---\n\nglm tuned\n")
    promptFile(
      dir,
      "gem.md",
      "---\nid: gem\nname: Gemini 4 Neon\nscope: model\nmatch: gemini-4-neon\n---\n\ngemini tuned\n",
    )

    // An exact token still wins and is reported as exact.
    const exact = s.describe({ providerID: "opencode-go", modelID: "deepseek-v4-1-flash" })
    expect(exact.modelProfile?.id).toBe("ds")
    expect(exact.modelMatch).toBe("exact")
    expect(exact.resolved).toBe("profile:kiki-spec+ds")

    // Typo / renamed alias: the closest family profile is used instead of global only.
    const typo = s.describe({ providerID: "opencode-go", modelID: "deepsek-v4.1-flash" })
    expect(typo.modelProfile?.id).toBe("ds")
    expect(typo.modelMatch).toBe("nearest")
    expect(typo.resolved).toBe("profile:kiki-spec+ds")
    expect(s.resolve({ providerID: "opencode-go", modelID: "glm-5.3-flsh" }).profiles.map((p) => p.id)).toEqual([
      "kiki-spec",
      "glm",
    ])

    // Unrelated models stay global-only instead of borrowing a random jailbreak.
    for (const modelID of ["o3-mini", "totally-unknown-model", "phi-4"]) {
      const body = s.describe({ providerID: "opencode-go", modelID })
      expect(body.modelProfile).toBeUndefined()
      expect(body.modelMatch).toBeUndefined()
      expect(body.resolved).toBe("profile:kiki-spec")
    }

    // Manual and none choices never use the nearest fallback.
    s.setModel("glm")
    expect(s.describe({ providerID: "opencode-go", modelID: "deepsek-v4.1-flash" }).modelMatch).toBeUndefined()
    s.setModel("none")
    expect(s.describe({ providerID: "opencode-go", modelID: "deepsek-v4.1-flash" }).modelProfile).toBeUndefined()
  })
})
