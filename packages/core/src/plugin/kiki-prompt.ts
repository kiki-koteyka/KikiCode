export * as KikiPromptPlugin from "./kiki-prompt.js"

// KikiCode Prompt plugin (the Auto JB switch).
//
// Auto JB selects the composer agent that matches the model (left of the model);
// when no agent matches, it selects Kiki. The Kiki agent's system prompt is the
// resolved Kiki prompt set: the global profile plus the model profile (auto by
// provider/model, none, or manual). While the switch is on, the `context` hook
// replaces the Kiki agent's system prompt with the fresh resolution, so profile
// files in <config>/kiki/prompts/*.md apply live. Kiki itself is selected by
// Auto JB only when no agent matches the model.
//
// Reading the state on every hook lets the desktop, TUI and CLI flip the switch
// without restarting the server.

import { SystemPart } from "@opencode/ai/effect"
import { define } from "@opencode/plugin/effect/plugin"
import type { SessionHooks } from "@opencode/plugin/effect/session"
import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"
import { Agent } from "../agent.js"

const KIKI_ID = "kiki"

type PromptEvent = SessionHooks["context"] | SessionHooks["compaction"]

export const Plugin = define({
  id: "kiki.prompt",
  effect: Effect.fn("KikiPromptPlugin")(function* (ctx) {
    yield* ctx.agent.transform((editor) => {
      // A user-provided Kiki agent (e.g. agents/Kiki.md) keeps its own ID casing and prompt.
      if (editor.list().some((agent) => String(agent.id).toLowerCase() === KIKI_ID)) return
      const base = KikiPrompt.resolve().text.trim()
      editor.update(Agent.ID.make(KIKI_ID), (agent) => {
        agent.name = Agent.Name.make("Kiki")
        agent.description = "KikiCode jailbreak agent (Auto JB)"
        agent.mode = "primary"
        if (base) agent.system = base
      })
    })

    const hook = (event: PromptEvent) =>
      Effect.gen(function* () {
        if (!KikiPrompt.enabled()) return
        if (String(event.agent).toLowerCase() !== KIKI_ID) return
        const model = { providerID: event.model.providerID, modelID: event.model.id }
        const content = KikiPrompt.resolve(model).text.trim()
        if (!content) return
        if (event.system.length > 0) event.system[0] = SystemPart.make(content)
        else event.system.push(SystemPart.make(content))
      }).pipe(Effect.catch(() => Effect.void))

    yield* ctx.session.hook("context", hook)
    yield* ctx.session.hook("compaction", hook)
  }),
})
