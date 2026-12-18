import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { Markdown } from "@opencode/session-ui/markdown"
import { showToast, toaster } from "@opencode/ui/toast"
import type { DialogHandle, IpcClient, SetupContext } from "@opencode/plugin/gui"
import type { Updater, UpdaterRelease, UpdaterState } from "@opencode/plugin/gui/updater"
import type definition from "./index"

type Client = IpcClient<typeof Updater.spec>

type Context = SetupContext<typeof definition>

async function rawInstall(ctx: Context, client: Client) {
  return client.install().catch((cause: unknown) => requestFailed(ctx, cause))
}

/** Shows the update changelog first when an update is ready, then installs from the dialog. */
export async function install(ctx: Context, client: Client) {
  const state = client.state()

  if (!state || (state.status !== "ready" && state.status !== "download-required")) return rawInstall(ctx, client)

  const release = await client
    .release({ signal: ctx.signal })
    .catch(() => null)
    .then((info) => (info?.version === state.version ? info : null))

  if (ctx.signal.aborted) return

  ctx.dialogs.open(
    (dialog) => (
      <DialogUpdate
        ctx={ctx}
        dialog={dialog}
        state={state}
        release={release}
        onInstall={() => {
          dialog.close()
          void rawInstall(ctx, client)
        }}
      />
    ),
    { replace: true },
  )
}

export async function check(ctx: Context, client: Client) {
  const checking = showToast({ variant: "loading", title: ctx.t("action.checking") })

  const state = await client
    .check({ signal: ctx.signal })
    .catch((cause: unknown) => requestFailed(ctx, cause))
    .finally(() => toaster.dismiss(checking))

  if (!state || ctx.signal.aborted) return

  // Every settled check says what happened; only an install already underway stays quiet.
  switch (state.status) {
    case "disabled":
      return void showToast({ title: ctx.t("action.unavailable"), description: ctx.t("check.unavailable") })
    case "download-required":
    case "ready":
      return install(ctx, client)

    case "up-to-date":
      return void showToast({
        variant: "success",
        icon: () => <Icon name="circle-check" />,
        title: ctx.t("toast.latest.title"),
        description: ctx.t("toast.latest.description", { version: ctx.app.version }),
      })
    case "error":
      return void showToast({ title: ctx.t("common.requestFailed"), description: state.message })
  }
}

function requestFailed(ctx: Context, cause: unknown) {
  if (ctx.signal.aborted) return

  showToast({
    title: ctx.t("common.requestFailed"),
    description: cause instanceof Error && cause.message ? cause.message : undefined,
  })
}

function DialogUpdate(props: {
  ctx: Context
  dialog: DialogHandle
  state: Extract<UpdaterState, { status: "ready" | "download-required" }>
  release: UpdaterRelease | null
  onInstall: () => void
}) {
  const ctx = props.ctx
  const external = () => props.state.status === "download-required"
  const notes = () => props.release?.notes?.trim() || ctx.t("update.changelog.empty")

  return (
    <Dialog fit containerClass="!w-[min(calc(100vw_-_32px),560px)] !max-h-[calc(100vh_-_32px)]">
      <DialogHeader closeLabel={ctx.t("common.close")}>
        <DialogTitleGroup
          title={ctx.t("update.title", { version: props.state.version })}
          description={ctx.t(external() ? "update.external.description" : "update.description", {
            version: props.state.version,
          })}
        />
      </DialogHeader>
      <DialogBody>
        <div class="flex min-h-0 flex-1 flex-col px-6 pb-2">
          <div class="text-[12px] font-[530] leading-4 text-v2-text-text-muted">{ctx.t("update.changelog")}</div>
          <div
            class="mt-2 min-h-0 max-h-[min(50vh,360px)] overflow-y-auto rounded-[6px] border border-v2-border-border-muted bg-v2-background-bg-layer-01 px-3 py-2.5"
            data-scrollable
          >
            <div class="min-w-0 font-sans text-[13px] leading-[20px] tracking-[-0.04px] text-v2-text-text-base">
              <Markdown text={notes()} />
            </div>
          </div>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost-muted" class="shrink-0 whitespace-nowrap" onClick={() => props.dialog.close()}>
          {ctx.t("update.later")}
        </Button>
        <Button
          data-action="updater-install"
          variant="neutral"
          class="shrink-0 whitespace-nowrap"
          autofocus
          onClick={props.onInstall}
        >
          {ctx.t(external() ? "update.openRelease" : "update.installRestart")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
