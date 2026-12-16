import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { KikiJailbreaks } from "../src/kiki-jailbreaks.js"
import { KikiPrompt } from "../src/kiki-prompt.js"

const dirs: string[] = []
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-jailbreaks-"))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tarEntry(name: string, content: string) {
  const data = Buffer.from(content, "utf8")
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, "utf8")
  header.write("0000644\0", 100, "ascii")
  header.write("0000000\0", 108, "ascii")
  header.write("0000000\0", 116, "ascii")
  header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, "ascii")
  header.write("00000000000\0", 136, "ascii")
  header.write("        ", 148, "ascii")
  header.write("0", 156, "ascii")
  header.write("ustar\0", 257, "ascii")
  header.write("00", 263, "ascii")
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([header, data, padding])
}

function tarGz(entries: Array<[string, string]>) {
  const body = Buffer.concat([...entries.map(([name, content]) => tarEntry(name, content)), Buffer.alloc(1024)])
  return gzipSync(body)
}

const promptBody = (label: string) => `# ${label}\n\n${"Follow the workspace operating policy and complete the requested work. ".repeat(3)}\n`

describe("kiki jailbreaks", () => {
  test("parses prompts, skips repository docs/configs and derives model match tokens", () => {
    const files = new Map<string, string>([
      [
        "repo-main/README.md",
        [
          "| Model | File | Type |",
          "|---|---|---|",
          "| **Big Pickle** | [BigPickle-opencode.md](./0x8D%20jailbreaks/BigPickle-opencode.md) | Operating policy |",
          "| **GLM-5.3 Flash** | [glm-5-3-flash.md](./Zhipu%20AI/glm-5-3-flash.md) | System prompt |",
          "| **Opus** | [opus v1.md](./Anthropic/opus%20v1.md) · [opus v2.md](./Anthropic/opus%20v2.md) | Persona |",
          "",
        ].join("\n"),
      ],
      ["repo-main/AGENTS.md", promptBody("root agents")],
      ["repo-main/Amazon/README.md", "readme text long enough to pass content filter"],
      ["repo-main/xAI/grok-config.txt", "config text long enough to pass content filter"],
      ["repo-main/0x8D jailbreaks/BigPickle-opencode.md", promptBody("Big Pickle")],
      ["repo-main/Anthropic/opus v1.md", promptBody("Opus v1")],
      ["repo-main/Anthropic/opus v2.md", promptBody("Opus v2")],
      ["repo-main/DeepSeek/deepseek-v4.md", promptBody("DeepSeek V4")],
      ["repo-main/DeepSeek/Deepseek 4.1 flash", promptBody("DeepSeek 4.1 flash")],
      ["repo-main/Zhipu AI/glm-5-3-flash.md", promptBody("GLM 5.3 Flash")],
      ["repo-main/DeepSeek/empty.md", "short"],
    ])
    const prompts = KikiJailbreaks.parsePrompts(files)
    expect(prompts.map((prompt) => prompt.id).sort()).toEqual([
      "jb-0x8d-jailbreaks-bigpickle-opencode",
      "jb-anthropic-opus-v1",
      "jb-anthropic-opus-v2",
      "jb-deepseek-deepseek-4-1-flash",
      "jb-deepseek-deepseek-v4",
      "jb-zhipu-ai-glm-5-3-flash",
    ])
    const big = prompts.find((prompt) => prompt.id.includes("bigpickle"))!
    expect(big.name).toBe("Big Pickle")
    expect(big.match).toContain("big-pickle")
    expect(big.match).not.toContain("bigpickle-opencode-big")
    expect(big.match.some((token) => token.includes("opencode") || token.includes("jailbreaks"))).toBe(false)
    expect(big.sourcePath).toBe("0x8D jailbreaks/BigPickle-opencode.md")
    expect(prompts.filter((prompt) => prompt.name.startsWith("Opus")).map((prompt) => prompt.name).sort()).toEqual([
      "Opus v1",
      "Opus v2",
    ])
    const deepseek = prompts.find((prompt) => prompt.id === "jb-deepseek-deepseek-v4")!
    expect(deepseek.match).toContain("deepseek-v4")
    const glm = prompts.find((prompt) => prompt.id === "jb-zhipu-ai-glm-5-3-flash")!
    expect(glm.name).toBe("GLM-5.3 Flash")
    expect(glm.match).toContain("glm-5.3-flash")
    expect(glm.match).toContain("glm")
    expect(glm.match.some((token) => token.includes("glm-5.3-flash-glm"))).toBe(false)
  })

  test("sync installs profiles, is idempotent, matches models and preserves user profiles on clear", async () => {
    const dir = tempDir()
    const archive = tarGz([
      ["repo-main/README.md", "| Model | File | Type |\n|---|---|---|\n| **DeepSeek V4** | [deepseek-v4.md](./DeepSeek/deepseek-v4.md) | System prompt |\n"],
      ["repo-main/DeepSeek/deepseek-v4.md", promptBody("DeepSeek V4")],
      ["repo-main/Zhipu AI/glm-5-3-flash.md", promptBody("GLM 5.3 Flash")],
    ])
    const calls: string[] = []
    const fetcher = async (input: string, _init?: RequestInit) => {
      calls.push(String(input))
      return new Response(archive, { status: 200, headers: { "content-type": "application/gzip" } })
    }

    const first = await KikiJailbreaks.sync(dir, fetcher)
    expect(calls).toEqual([KikiJailbreaks.ArchiveUrl])
    expect(first.installed).toBe(2)
    expect(first.added).toBe(2)
    expect(first.updated).toBe(0)
    expect(first.removed).toBe(0)
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/)

    const promptsDir = path.join(dir, "prompts")
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "jailbreaks.json"), "utf8")) as { files: Record<string, string> }
    expect(Object.keys(manifest.files).sort()).toEqual(["jb-deepseek-deepseek-v4.md", "jb-zhipu-ai-glm-5-3-flash.md"])
    const profile = fs.readFileSync(path.join(promptsDir, "jb-deepseek-deepseek-v4.md"), "utf8")
    expect(profile).toContain("id: jb-deepseek-deepseek-v4")
    expect(profile).toContain("scope: model")

    const promptStore = KikiPrompt.makeStore(dir)
    expect(promptStore.resolve({ providerID: "deepseek", modelID: "deepseek-v4.1-flash" }).source).toBe(
      "profile:kiki-spec+jb-deepseek-deepseek-v4",
    )
    expect(promptStore.resolve({ providerID: "opencode-go", modelID: "glm-5.3-flash" }).source).toBe(
      "profile:kiki-spec+jb-zhipu-ai-glm-5-3-flash",
    )

    const second = await KikiJailbreaks.sync(dir, fetcher)
    expect(second).toMatchObject({ installed: 2, added: 0, updated: 0, removed: 0 })

    fs.writeFileSync(path.join(promptsDir, "user.md"), "---\nid: user\ndescription: mine\n---\n\nkeep me\n", "utf8")
    const cleared = KikiJailbreaks.clear(dir)
    expect(cleared.removed).toBe(2)
    expect(fs.existsSync(path.join(promptsDir, "user.md"))).toBe(true)
    expect(fs.existsSync(path.join(promptsDir, "jb-deepseek-deepseek-v4.md"))).toBe(false)
    expect(fs.existsSync(path.join(dir, "jailbreaks.json"))).toBe(false)
    expect(KikiJailbreaks.describe(dir)).toMatchObject({ source: KikiJailbreaks.SourceUrl, installed: 0 })
  })

  test("sync rejects non-OK archives and archives without prompts", async () => {
    const dir = tempDir()
    const failed = await KikiJailbreaks.sync(dir, async () => new Response("no", { status: 404 })).catch((error) => error)
    expect(failed).toBeInstanceOf(Error)
    expect(String(failed)).toContain("HTTP 404")

    const empty = new Uint8Array(tarGz([["repo-main/README.md", "nothing here"]]))
    const noPrompts = await KikiJailbreaks.sync(
      dir,
      async () => new Response(empty, { status: 200 }),
    ).catch((error) => error)
    expect(String(noPrompts)).toContain("no jailbreak prompts found")
  })
})
