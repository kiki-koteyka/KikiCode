import { KikiUpstream } from "@opencode/util/kiki-upstream"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.spoof,
  Effect.fn("cli.kiki.spoof")(function* (input) {
    const action = Option.getOrUndefined(input.action)?.trim().toLowerCase() ?? "status"
    if (action === "on" || action === "off") {
      KikiUpstream.set({ spoof: action === "on" })
    } else if (action !== "status") {
      process.stderr.write(`unknown spoof action: ${action} (expected on, off or status)\n`)
      process.exitCode = 1
      return
    }
    const state = KikiUpstream.describe()
    line(`spoof      ${state.spoof ? "ON" : "OFF"}  version=${state.version}  source=${state.source}`)
    line(`fallback   ${state.fallback}`)
    line(`config     ${state.path}`)
    line(
      state.spoof
        ? "note       free models work in KikiCode only while the version spoof is on"
        : "note       free models will fail with HTTP 426 UpgradeRequired while the spoof is off",
    )
  }),
)
