import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { statusReport } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.status,
  Effect.fn("cli.kiki.status")(function* () {
    process.stdout.write(statusReport() + "\n")
  }),
)
