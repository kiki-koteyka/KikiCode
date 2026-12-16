import { createMemo, createSignal } from "solid-js"
import { authTokenFromCredentials } from "@/runtime/server/api"
import { ServerConnection, useServers } from "@/runtime/server/registry"

// Shared KikiCode side-channel plumbing for the app.
//
// `/_kiki/*` lives on the KikiCode server the window belongs to: the desktop
// sidecar when present, otherwise the server that served the web app, so
// requests never land on another saved server from the picker. The prompt
// switch state is shared through a module signal so the composer toggle and
// Settings → KikiCode stay in sync without a refetch.

export function useKikiApi() {
  const servers = useServers()

  const connection = createMemo(() => {
    const candidates = servers.list.filter((item) => ServerConnection.http(item)?.url)
    const conn =
      candidates.find((item) => ServerConnection.builtin(item)) ??
      candidates.find((item) => servers.current(item)) ??
      candidates.find((item) => ServerConnection.local(item, servers.ownUrl())) ??
      candidates[0]
    return conn ? ServerConnection.http(conn) : undefined
  })

  const endpoint = (path: string) => {
    const http = connection()
    if (!http?.url) return undefined
    return new URL(path, http.url)
  }

  const headers = (json = false): Record<string, string> | undefined => {
    const http = connection()
    if (!http?.url) return undefined
    const result: Record<string, string> = {}
    if (http.password) result.authorization = `Basic ${authTokenFromCredentials({ password: http.password })}`
    if (json) result["content-type"] = "application/json"
    return result
  }

  // Changes whenever the server endpoint or credential changes, so effects keyed
  // on it refetch once the connection appears or is replaced.
  const key = createMemo(() => {
    const http = connection()
    return http?.url ? `${http.url}|${http.password ?? ""}` : ""
  })

  return { connection, endpoint, headers, key }
}

const [promptEnabled, setPromptEnabled] = createSignal<boolean>()

export { promptEnabled as kikiPromptEnabled, setPromptEnabled as setKikiPromptEnabled }

// Sidecar reads (appearance, prompt switch) used to fire once when the server
// connection key appeared. If that first request failed while the local server
// was still starting/restarting, nothing re-fetched until a Settings tab was
// opened. This tiny driver retries failed tasks with capped backoff and lets a
// wake-up call re-run them immediately; a successful task resets the backoff.
export function createKikiRetry() {
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempt = 0
  let disposed = false
  let running = false
  let queued = false

  const clear = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
  }

  const schedule = (task: () => Promise<boolean>, delay: number) => {
    clear()
    if (disposed) return
    timer = setTimeout(() => {
      timer = undefined
      void execute(task)
    }, delay)
  }

  const execute = async (task: () => Promise<boolean>) => {
    if (disposed) return
    if (running) {
      queued = true
      return
    }
    running = true
    let ok = false
    try {
      ok = await task()
    } catch {
      ok = false
    }
    running = false
    if (disposed) return
    if (ok) {
      attempt = 0
      if (queued) {
        queued = false
        void execute(task)
      }
      return
    }
    if (queued) {
      queued = false
      attempt = 0
      void execute(task)
      return
    }
    attempt += 1
    schedule(task, Math.min(10000, 1000 * 2 ** Math.min(attempt - 1, 4)))
  }

  return {
    start(task: () => Promise<boolean>) {
      attempt = 0
      queued = false
      void execute(task)
    },
    retry(task: () => Promise<boolean>) {
      attempt = 0
      void execute(task)
    },
    dispose() {
      disposed = true
      queued = false
      clear()
    },
  }
}
