import { For } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Dialog } from "@opencode/ui/dialog"
import { Markdown } from "@opencode/session-ui/markdown"
import { usePlugin, type DialogHandle, type SetupContext } from "@opencode/plugin/gui"
import type definition from "./index"
import { compareVersions, fetchReleases, normalizeVersion } from "./github"

export type Highlight = {
  title: string
  description: string
  media?: { type: "image" | "video"; src: string; alt?: string }
}

/**
 * The release notes of every KikiCode release published since `previous`, from GitHub Releases.
 * Rejects when the request fails, so the release stays unseen for the next start.
 */
export async function loadWhatsNewHighlights(input: {
  readonly previous: string
  readonly current: string
  readonly signal: AbortSignal
}): Promise<readonly Highlight[]> {
  const releases = await fetchReleases({
    signal: input.signal,
    userAgent: `KikiCode/${input.current}`,
  })

  const current = normalizeVersion(input.current)
  const previous = normalizeVersion(input.previous)

  if (!current || !previous) return []

  const highlights: Highlight[] = []

  for (const release of releases) {
    if (compareVersions(release.version, previous) <= 0) break

    if (compareVersions(release.version, current) > 0) continue
    const description = release.notes.trim()

    if (!description) continue
    highlights.push({ title: release.name, description })

    if (highlights.length >= 5) break
  }

  return highlights
}

/** Opens What's New above any open dialog. */
export function openWhatsNew(ctx: SetupContext<typeof definition>, highlights: readonly Highlight[]) {
  ctx.dialogs.open((dialog) => <DialogReleaseNotes highlights={highlights} dialog={dialog} />)
}

function DialogReleaseNotes(props: { highlights: readonly Highlight[]; dialog: DialogHandle }) {
  const ctx = usePlugin<typeof definition>()

  function handleClose() {
    props.dialog.close()
  }

  function handleDisable() {
    ctx.stores.releaseNotes.update((draft) => {
      draft.enabled = false
    })
    handleClose()
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key !== "Escape") return

    e.preventDefault()
    handleClose()
  }

  return (
    <Dialog
      size="large"
      fit
      class="w-[min(calc(100vw-40px),720px)] h-[min(calc(100vh-40px),560px)] -mt-20 min-h-0 overflow-hidden"
    >
      <div class="flex flex-1 min-w-0 min-h-0 flex-col p-8" tabIndex={0} autofocus onKeyDown={handleKeyDown}>
        {/* Release notes of every release since the last seen version, newest first, in one scrollable changelog. */}
        <div class="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pr-2" data-scrollable>
          <For each={props.highlights}>
            {(highlight) => (
              <div class="min-w-0">
                <h2 class="text-16-medium text-text-strong">{highlight.title}</h2>
                <div class="mt-2 min-w-0 text-14-regular text-text-base">
                  <Markdown text={highlight.description} />
                </div>
              </div>
            )}
          </For>
        </div>

        <div class="mt-4 flex flex-col items-start gap-3">
          <Button variant="contrast" size="large" onClick={handleClose}>
            {ctx.t("common.close")}
          </Button>
          <Button variant="ghost" size="small" onClick={handleDisable}>
            {ctx.t("releaseNotes.action.hideFuture")}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
