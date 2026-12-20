import { createMemo, createSignal } from "solid-js"
import { KikiJailbreaks } from "@opencode/util/kiki-jailbreaks"
import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { KikiUpstream } from "@opencode/util/kiki-upstream"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { useTheme } from "../context/theme"
import { useToast } from "../ui/toast"

type Item = DialogSelectOption<string> & { category: string }

// KikiCode control panel for the TUI (`/kikicode`). Reads and writes the same
// state files as the CLI `kiki` command and the desktop Settings tab, so a
// change here applies on the next model request without a restart.
export function DialogKikicode() {
  const theme = useTheme()
  const toast = useToast()
  const [version, setVersion] = createSignal(0)

  const snapshot = createMemo(() => {
    version()
    return { prompt: KikiPrompt.describe(), upstream: KikiUpstream.describe(), jailbreaks: KikiJailbreaks.describe() }
  })

  const items = createMemo<Item[]>(() => {
    const { prompt, upstream, jailbreaks } = snapshot()
    const on = theme.text.feedback.success.base
    const off = theme.text.muted
    const selected = theme.hue.accent[500]
    return [
      {
        value: "prompt.toggle",
        category: "Switches",
        title: "Auto JB",
        description: "Select the model-matched agent in the composer; replaces project AGENTS.md",
        footer: prompt.enabled ? "ON" : "OFF",
        footerColor: prompt.enabled ? on : off,
      },
      {
        value: "version.spoof",
        category: "Switches",
        title: "Version spoof",
        description: "Keeps built-in free models working; OFF sends the real CLI version and fails with HTTP 426",
        footer: upstream.spoof ? `ON · ${upstream.version}` : "OFF",
        footerColor: upstream.spoof ? on : off,
      },
      {
        value: "jailbreaks.sync",
        category: "Jailbreaks",
        title: "Pull jailbreaks from GitHub",
        description: `Download ${KikiJailbreaks.SourceLabel} into jb-* prompt profiles (runtime sync)`,
        footer: jailbreaks.installed ? `${jailbreaks.installed} installed` : "not synced",
      },
      ...(jailbreaks.installed
        ? [
            {
              value: "jailbreaks.clear",
              category: "Jailbreaks",
              title: "Remove synced jailbreaks",
              description: "Delete jb-* profiles synced from GitHub; your own profiles stay",
            },
          ]
        : []),
      ...prompt.profiles.map((profile) => ({
        value: `prompt.global.${profile.id}`,
        category: "Global profile",
        title: profile.name,
        description: profile.description || profile.id,
        footer: prompt.global === profile.id ? "selected" : profile.scope === "model" ? profile.match.join(", ") : "",
        footerColor: prompt.global === profile.id ? selected : undefined,
      })),
      {
        value: "prompt.model.auto",
        category: "Model profile",
        title: "Auto",
        description: "Match the model profile by provider/model tokens; no match adds nothing",
        footer: prompt.model === "auto" ? "selected" : "",
        footerColor: prompt.model === "auto" ? selected : undefined,
      },
      {
        value: "prompt.model.none",
        category: "Model profile",
        title: "None",
        description: "Use only the global profile",
        footer: prompt.model === "none" ? "selected" : "",
        footerColor: prompt.model === "none" ? selected : undefined,
      },
      ...prompt.profiles.map((profile) => ({
        value: `prompt.model.${profile.id}`,
        category: "Model profile",
        title: profile.name,
        description: profile.description || profile.id,
        footer: prompt.model === profile.id ? "selected" : profile.scope === "model" ? profile.match.join(", ") : "",
        footerColor: prompt.model === profile.id ? selected : undefined,
      })),
    ]
  })

  const select = async (value: string) => {
    try {
      if (value === "version.spoof") KikiUpstream.set({ spoof: !KikiUpstream.describe().spoof })
      else if (value === "prompt.toggle") KikiPrompt.setEnabled(!KikiPrompt.enabled())
      else if (value === "jailbreaks.sync") await KikiJailbreaks.sync()
      else if (value === "jailbreaks.clear") KikiJailbreaks.clear()
      else if (value.startsWith("prompt.global.")) KikiPrompt.setGlobal(value.slice("prompt.global.".length))
      else if (value.startsWith("prompt.model.")) KikiPrompt.setModel(value.slice("prompt.model.".length))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
    setVersion((current) => current + 1)
  }

  return (
    <DialogSelect
      title="KikiCode"
      options={items()}
      renderFilter
      onSelect={(option) => select(option.value)}
      emptyView={
        <box>
          <text fg={theme.text.muted}>Nothing to configure</text>
        </box>
      }
    />
  )
}
