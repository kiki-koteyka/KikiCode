import { KikiAppearance } from "@opencode/util/kiki-appearance"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line } from "./shared"

function color(value: string | undefined) {
  if (value === undefined) return undefined
  if (value === "" || value.toLowerCase() === "none") return null
  return value
}

export default Runtime.handler(
  Commands.commands.kiki.commands.appearance,
  Effect.fn("cli.kiki.appearance")(function* (input) {
    const preset = Option.getOrUndefined(input.preset)
    const background = color(Option.getOrUndefined(input.background))
    const accent = color(Option.getOrUndefined(input.accent))
    const patch: Parameters<typeof KikiAppearance.set>[0] = {}
    if (input.reset) patch.reset = true
    if (preset !== undefined) patch.preset = preset
    if (background !== undefined) patch.background = background
    if (accent !== undefined) patch.accent = accent

    if (Object.keys(patch).length > 0) {
      const ok = yield* Effect.try({
        try: () => {
          KikiAppearance.set(patch)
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
    }

    const state = KikiAppearance.describe()
    line(`background ${state.background || "theme default"}${state.scheme ? `  (${state.scheme} palette)` : ""}`)
    line(`accent     ${state.accent || "theme default"}`)
    line(`config     ${state.path}`)
    if (Object.keys(patch).length === 0) {
      line("presets    " + state.presets.map((item) => `${item.id} (${item.background || "default"}/${item.accent || "-"})`).join(", "))
    }
  }),
)
