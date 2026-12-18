import { createMemo } from "solid-js"
import { KikiAgentSuggest } from "@opencode/util/kiki-agent-suggest"
import { useLocal } from "../context/local"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"

export function DialogAgent() {
  const local = useLocal()
  const dialog = useDialog()

  const options = createMemo<DialogSelectOption<string>[]>(() => {
    const agents = local.agent.list()
    const model = local.model.current()
    const { suggested, others } = KikiAgentSuggest.suggestAgents(agents, model, { limit: 5 })
    const option = (item: (typeof agents)[number], category?: string): DialogSelectOption<string> => ({
      value: item.id,
      title: item.id,
      description: item.description,
      ...(category ? { category } : {}),
    })
    return [
      ...suggested.map(({ agent }) => option(agent, "Suggested")),
      ...others.map((agent) => option(agent, suggested.length > 0 ? "All agents" : undefined)),
    ]
  })

  return (
    <DialogSelect
      title="Select agent"
      searchInTitle
      titlePlaceholder="Search agents"
      scrollbar
      current={local.agent.current()?.id}
      options={options()}
      onSelect={(option) => {
        local.agent.set(option.value)
        dialog.clear()
      }}
    />
  )
}
