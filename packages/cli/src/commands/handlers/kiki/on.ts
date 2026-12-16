import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line, promptSummary } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.on,
  Effect.fn("cli.kiki.on")(function* () {
    KikiPrompt.setEnabled(true)
    line(`Kiki prompt switch: ${promptSummary()}`)
  }),
)
