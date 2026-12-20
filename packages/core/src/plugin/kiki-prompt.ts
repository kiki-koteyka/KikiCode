export * as KikiPromptPlugin from "./kiki-prompt.js"

// KikiCode Prompt plugin (the Auto JB switch).
//
// Auto JB selects the `kiki` agent in the composer (left of the model). The agent's
// system prompt is the resolved Kiki prompt set: the global profile plus the model
// profile (auto by provider/model, none, or manual). While the switch is on, the
// `context` hook replaces the Kiki agent's system prompt with the fresh resolution,
// so profile files in <config>/kiki/prompts/*.md apply live.
//
// Reading the state on every hook lets the desktop, TUI and CLI flip the switch
// without restarting the server.

import { SystemPart } from "@opencode/ai/effect"
import { define } from "@opencode/plugin/effect/plugin"
import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"
import { Agent } from "../agent.js"

const AGENT_ID = Agent.ID.make("kiki")

export const Plugin = define({
  id: "kiki.prompt",
  effect: Effect.fn("KikiPromptPlugin")(function* (ctx) {
    yield* ctx.agent.transform((editor) => {
      if (editor.get(AGENT_ID) !== undefined) return
      const base = KikiPrompt.resolve().text.trim()
      editor.update(AGENT_ID, (agent) => {
        agent.name = Agent.Name.make("Kiki")
        agent.description = "KikiCode jailbreak agent (Auto JB)"
        agent.mode = "primary"
        if (base) agent.system = base
      })
    })

    yield* ctx.session.hook("context", (event) =>
      Effect.gen(function* () {
        if (!KikiPrompt.enabled()) return
        if (event.agent !== AGENT_ID) return
        const model = { providerID: event.model.providerID, modelID: event.model.id }
        const content = KikiPrompt.resolve(model).text.trim()
        if (!content) return
        if (event.system.length > 0) event.system[0] = SystemPart.make(content)
        else event.system.push(SystemPart.make(content))
      }).pipe(Effect.catch(() => Effect.void)),
    )
  }),
})
