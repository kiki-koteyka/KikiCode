import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { line } from "./shared"

export default Runtime.handler(
  Commands.commands.kiki.commands.profiles,
  Effect.fn("cli.kiki.profiles")(function* () {
    const state = KikiPrompt.describe()
    line(`profiles dir: ${state.profilesDir}`)
    for (const profile of state.profiles) {
      const scope = profile.scope === "model" ? `model(${profile.match.join(",")})` : "universal"
      const marks = [
        profile.id === state.global ? "global" : undefined,
        profile.id === state.model ? "model" : undefined,
      ].filter(Boolean)
      line(`  ${profile.id.padEnd(16)} ${profile.builtin ? "builtin" : "file   "} ${scope.padEnd(24)} ${String(profile.length).padStart(6)} chars  ${profile.name}${marks.length ? `  [${marks.join(", ")}]` : ""}`)
    }
  }),
)
