import { Global } from "@opencode/util/global"
import { KikiJailbreaks } from "@opencode/util/kiki-jailbreaks"
import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { KikiUpstream } from "@opencode/util/kiki-upstream"
import { EOL } from "node:os"
import path from "node:path"

export function line(text = "") {
  process.stdout.write(text + EOL)
}

export function promptSummary() {
  const state = KikiPrompt.describe()
  const mode = state.enabled ? "ON " : "OFF"
  const model = state.model === "auto" ? "auto" : state.model === "none" ? "none" : state.model
  return `${mode}  global=${state.global}  model=${model}  (${state.text.length} chars)`
}

export function statusReport() {
  const upstream = KikiUpstream.describe()
  const jailbreaks = KikiJailbreaks.describe()
  const rows = [
    ["prompt", promptSummary()],
    ["spoof", `${upstream.spoof ? "ON " : "OFF"}  version=${upstream.version}  source=${upstream.source}`],
    ["jailbreaks", `${jailbreaks.installed} profiles` + (jailbreaks.syncedAt ? `  synced=${jailbreaks.syncedAt}` : "")],
    ["config", path.join(Global.Path.config, "kiki")],
  ] as const
  return rows.map(([key, value]) => `${key.padEnd(8)} ${value}`).join(EOL)
}
