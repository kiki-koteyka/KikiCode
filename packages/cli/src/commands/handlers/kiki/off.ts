import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line, promptSummary } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.off,
  Effect.fn("cli.kiki.off")(function* () {
    KikiPrompt.setEnabled(false)
    line(`Kiki prompt switch: ${promptSummary()}`)
  }),
)
