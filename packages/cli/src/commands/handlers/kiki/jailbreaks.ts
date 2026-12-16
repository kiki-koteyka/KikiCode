import { KikiJailbreaks } from "@opencode/util/kiki-jailbreaks"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.jailbreaks,
  Effect.fn("cli.kiki.jailbreaks")(function* (input) {
    const action = Option.getOrUndefined(input.action)?.trim().toLowerCase() ?? "status"
    if (action === "sync") {
      const result = yield* Effect.result(
        Effect.tryPromise({
          try: () => KikiJailbreaks.sync(),
          catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
        }),
      )
      if (result._tag === "Failure") {
        process.stderr.write(`jailbreaks sync failed: ${result.failure}\n`)
        process.exitCode = 1
        return
      }
      const state = result.success
      line(
        `jailbreaks ${state.installed} installed · added ${state.added} · updated ${state.updated} · removed ${state.removed}`,
      )
      line(`source     ${state.source}`)
      line(`synced     ${state.syncedAt}`)
      line(`sha256     ${state.sha256?.slice(0, 16)}`)
      return
    }
    if (action === "clear") {
      const result = KikiJailbreaks.clear()
      line(`jailbreaks removed ${result.removed}`)
      return
    }
    if (action !== "status") {
      process.stderr.write(`unknown jailbreaks action: ${action} (expected sync, clear or status)\n`)
      process.exitCode = 1
      return
    }
    const state = KikiJailbreaks.describe()
    line(`jailbreaks ${state.installed} installed`)
    line(`source     ${state.source}`)
    if (state.syncedAt) line(`synced     ${state.syncedAt}`)
  }),
)
