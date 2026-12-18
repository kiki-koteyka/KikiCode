import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line, promptSummary } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.model,
  Effect.fn("cli.kiki.model")(function* (input) {
    const ok = yield* Effect.try({
      try: () => {
        KikiPrompt.setModel(input.profile)
        return true
      },
      catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
    }).pipe(
      Effect.catch((error) => {
        process.stderr.write(`${error.message}\n`)
        process.exitCode = 1
        return Effect.succeed(false)
      }),
    )
    if (!ok) return
    line(`Kiki prompt model profile: ${promptSummary()}`)
  }),
)
