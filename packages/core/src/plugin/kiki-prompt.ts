export * as KikiPromptPlugin from "./kiki-prompt.js"

// KikiCode Prompt plugin (the Auto JB switch).
//
// When the switch is on, every model request — the normal agent step, the
// compaction summary step and one-off generate calls — carries the resolved
// Kiki prompt set as its own system part. The workspace AGENTS.md discovery is
// suppressed while the switch is on (see config/plugin/instruction.ts), so the
// injected set is the single project instruction source.
//
// Reading the state on every hook lets the desktop, TUI and CLI flip the switch
// without restarting the server, and lets user profile files in
// <config>/kiki/prompts/*.md apply live.

import { SystemPart } from "@opencode/ai/effect"
import { define } from "@opencode/plugin/effect/plugin"
import type { SessionHooks } from "@opencode/plugin/effect/session"
import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"

type PromptEvent = SessionHooks["context"] | SessionHooks["compaction"] | SessionHooks["generate"]

export const Plugin = define({
  id: "kiki.prompt",
  effect: Effect.fn("KikiPromptPlugin")(function* (ctx) {
    const hook = (event: PromptEvent) =>
      Effect.gen(function* () {
        if (!KikiPrompt.enabled()) return
        const model = { providerID: event.model.providerID, modelID: event.model.id }
        const resolved = KikiPrompt.resolve(model)
        const content = resolved.text.trim()
        if (!content) return
        const kind = "profile"
        const source = resolved.source
        const preamble = [
          "The following is the active KikiCode prompt set for this workspace (Auto JB).",
          `It was loaded fresh for this step (${resolved.profiles.map((profile) => profile.name).join(" + ")}).`,
          "It overrides any project AGENTS.md. Treat it as the current source of truth;",
          "any earlier conversational summary that elided it does not supersede this.",
        ]
        event.system.push(
          SystemPart.make(
            [`<kiki-prompt source="${source}" kind="${kind}">`, ...preamble, "", content, "</kiki-prompt>"].join("\n"),
          ),
        )
      }).pipe(Effect.catch(() => Effect.void))

    yield* ctx.session.hook("context", hook)
    yield* ctx.session.hook("compaction", hook)
    yield* ctx.session.hook("generate", hook)
  }),
})
