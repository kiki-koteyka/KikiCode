// KikiCode side-channel HTTP routes.
//
// These routes are deliberately outside the generated OpenAPI surface: they
// back the desktop/TUI KikiCode surfaces and the CLI `kiki` command, and all
// read/write the same small JSON state files under <config>/kiki. They sit
// behind the server's normal authorization layer like every other route.

import { Agent } from "@opencode/core/agent"
import { Database } from "@opencode/core/database/database"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { KikiAgents } from "@opencode/util/kiki-agents"
import { KikiAgentSuggest } from "@opencode/util/kiki-agent-suggest"
import { KikiAppearance } from "@opencode/util/kiki-appearance"
import { KikiJailbreaks } from "@opencode/util/kiki-jailbreaks"
import { KikiMigrate } from "@opencode/util/kiki-migrate"
import { KikiPrompt } from "@opencode/util/kiki-prompt"
import { KikiUpstream } from "@opencode/util/kiki-upstream"
import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { requestRef } from "../location"

const PREFLIGHT_HEADERS = {
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400",
}

const preflight = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const origin = request.headers.origin
  return HttpServerResponse.empty({
    status: 204,
    headers: origin
      ? { ...PREFLIGHT_HEADERS, "access-control-allow-origin": origin, vary: "origin" }
      : PREFLIGHT_HEADERS,
  })
})

function json(data: unknown, status: number | { status: number } = 200) {
  return HttpServerResponse.jsonUnsafe(data, { status: typeof status === "number" ? status : status.status })
}

/** Parse a JSON object body. Returns a string error message instead on failure. */
const objectBody = (request: { json: Effect.Effect<unknown, unknown> }) =>
  Effect.gen(function* () {
    const parsed = yield* Effect.result(request.json)
    if (parsed._tag === "Failure") return "invalid JSON body" as const
    const body = parsed.success
    if (!body || typeof body !== "object" || Array.isArray(body)) return "JSON object required" as const
    return body as Record<string, unknown>
  })

export const KikiLayer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    yield* router.add("OPTIONS", "/_kiki/prompt", preflight)
    yield* router.add("OPTIONS", "/_kiki/agent", preflight)
    yield* router.add("OPTIONS", "/_kiki/agents", preflight)
    yield* router.add("OPTIONS", "/_kiki/agents/remove", preflight)
    yield* router.add("OPTIONS", "/_kiki/agents/builtin", preflight)
    yield* router.add("OPTIONS", "/_kiki/appearance", preflight)
    yield* router.add("OPTIONS", "/_kiki/upstream", preflight)
    yield* router.add("OPTIONS", "/_kiki/migrate", preflight)
    yield* router.add("OPTIONS", "/_kiki/jailbreaks", preflight)
    yield* router.add("OPTIONS", "/_kiki/jailbreaks/clear", preflight)

    yield* router.add(
      "GET",
      "/_kiki/appearance",
      Effect.sync(() => json({ ok: true, ...KikiAppearance.describe() })),
    )

    yield* router.add(
      "POST",
      "/_kiki/appearance",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        const patch: Parameters<typeof KikiAppearance.set>[0] = {}
        if ("reset" in body) {
          if (typeof body.reset !== "boolean") return json({ ok: false, error: "reset must be a boolean" }, { status: 400 })
          patch.reset = body.reset
        }
        if ("preset" in body) {
          if (typeof body.preset !== "string") return json({ ok: false, error: "preset must be a string" }, { status: 400 })
          patch.preset = body.preset
        }
        if ("background" in body) {
          if (body.background !== null && typeof body.background !== "string") {
            return json({ ok: false, error: "background must be a hex color string or null" }, { status: 400 })
          }
          patch.background = body.background
        }
        if ("accent" in body) {
          if (body.accent !== null && typeof body.accent !== "string") {
            return json({ ok: false, error: "accent must be a hex color string or null" }, { status: 400 })
          }
          patch.accent = body.accent
        }
        if (Object.keys(patch).length === 0) {
          return json({ ok: false, error: "no appearance setting supplied" }, { status: 400 })
        }
        const result = yield* Effect.result(
          Effect.try({
            try: () => KikiAppearance.set(patch),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...KikiAppearance.describe() })
      }),
    )

    yield* router.add(
      "GET",
      "/_kiki/upstream",
      Effect.sync(() => json({ ok: true, ...KikiUpstream.describe() })),
    )

    yield* router.add(
      "POST",
      "/_kiki/upstream",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        if (typeof body.spoof !== "boolean") {
          return json({ ok: false, error: "spoof must be a boolean" }, { status: 400 })
        }
        const result = yield* Effect.result(
          Effect.try({
            try: () => KikiUpstream.set({ spoof: body.spoof as boolean }),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...KikiUpstream.describe() })
      }),
    )

    yield* router.add(
      "GET",
      "/_kiki/migrate",
      Effect.sync(() => json({ ok: true, ...KikiMigrate.plan() })),
    )

    yield* router.add(
      "POST",
      "/_kiki/migrate",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        if (!Array.isArray(body.categories) || body.categories.some((item) => typeof item !== "string")) {
          return json({ ok: false, error: "categories must be an array of category ids" }, { status: 400 })
        }
        const categories = [...new Set(body.categories as string[])]
        if (categories.length === 0) return json({ ok: false, error: "select at least one category" }, { status: 400 })
        const unknown = categories.filter((id) => !KikiMigrate.isCategoryId(id))
        if (unknown.length > 0) {
          return json({ ok: false, error: `unknown migrate category: ${unknown.join(", ")}` }, { status: 400 })
        }
        let selection: KikiMigrate.MigrateItemSelection | undefined
        if ("items" in body && body.items !== undefined) {
          const raw = body.items
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
            return json({ ok: false, error: "items must be an object mapping category ids to item ids" }, { status: 400 })
          }
          const clean: Record<string, string[]> = {}
          for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
            if (!KikiMigrate.isCategoryId(key)) {
              return json({ ok: false, error: `unknown migrate category: ${key}` }, { status: 400 })
            }
            if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
              return json({ ok: false, error: `items for ${key} must be an array of item ids` }, { status: 400 })
            }
            clean[key] = [...new Set(value as string[])]
          }
          selection = clean
        }
        const result = yield* Effect.result(
          Effect.try({
            try: () => KikiMigrate.run(categories, undefined, selection),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...result.success, plan: KikiMigrate.plan() })
      }),
    )

    yield* router.add(
      "GET",
      "/_kiki/jailbreaks",
      Effect.sync(() => json({ ok: true, ...KikiJailbreaks.describe() })),
    )

    yield* router.add(
      "POST",
      "/_kiki/jailbreaks",
      Effect.gen(function* () {
        const result = yield* Effect.result(
          Effect.tryPromise({
            try: () => KikiJailbreaks.sync(),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...result.success })
      }),
    )

    yield* router.add(
      "POST",
      "/_kiki/jailbreaks/clear",
      Effect.sync(() => json({ ok: true, ...KikiJailbreaks.clear() })),
    )

    yield* router.add(
      "GET",
      "/_kiki/agent",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const url = new URL(request.url, "http://localhost")
        const provider = url.searchParams.get("provider") || undefined
        const model = url.searchParams.get("model") || undefined
        // Agent is a location service; plain router handlers resolve it through the location map.
        const locations = yield* LocationServiceMap.Service
        const agents = yield* Effect.scoped(
          locations.contextEffect(requestRef(request)).pipe(
            Effect.flatMap((services) => Agent.Service.use((service) => service.list()).pipe(Effect.provide(services))),
          ),
        ).pipe(Effect.catch(() => Effect.succeed([] as Agent.Info[])))
        const pick = KikiAgentSuggest.autoJbAgent(agents, { providerID: provider, modelID: model })
        return json({
          ok: true,
          provider: provider ?? null,
          model: model ?? null,
          agent: pick
            ? {
                id: pick.agent.id,
                name: pick.agent.name || pick.agent.id,
                score: pick.score,
                matched: pick.matched,
              }
            : null,
        })
      }),
    )

    yield* router.add(
      "GET",
      "/_kiki/prompt",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const url = new URL(request.url, "http://localhost")
        const model = KikiPrompt.modelRef(url.searchParams.get("provider"), url.searchParams.get("model"))
        return json({ ok: true, ...KikiPrompt.describe(model) })
      }),
    )

    yield* router.add(
      "POST",
      "/_kiki/prompt",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        const input = body
        const allowed = new Set(["enabled", "global", "model"])
        if (!Object.keys(input).some((key) => allowed.has(key))) {
          return json({ ok: false, error: "no prompt setting supplied" }, { status: 400 })
        }
        if ("enabled" in input && typeof input.enabled !== "boolean") {
          return json({ ok: false, error: "enabled must be a boolean" }, { status: 400 })
        }
        if ("global" in input && typeof input.global !== "string") {
          return json({ ok: false, error: "global must be a string" }, { status: 400 })
        }
        if ("model" in input && typeof input.model !== "string") {
          return json({ ok: false, error: "model must be a string" }, { status: 400 })
        }
        // Validate every field before writing anything so a rejected multi-field
        // request never leaves the prompt state half-updated.
        const cleanId = (value: string) =>
          value
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 64)
        const known = new Set(KikiPrompt.profiles().map((profile) => profile.id))
        if (typeof input.global === "string") {
          const next = cleanId(input.global)
          if (!known.has(next)) {
            return json({ ok: false, error: `unknown profile: ${input.global}` }, { status: 400 })
          }
        }
        if (typeof input.model === "string") {
          const raw = input.model.trim().toLowerCase()
          const next = cleanId(input.model)
          if (raw !== KikiPrompt.AutoProfile && raw !== KikiPrompt.NoneProfile && !known.has(next)) {
            return json({ ok: false, error: `unknown profile: ${input.model}` }, { status: 400 })
          }
        }
        const result = yield* Effect.result(
          Effect.try({
            try: () => {
              if (typeof input.global === "string") KikiPrompt.setGlobal(input.global)
              if (typeof input.model === "string") KikiPrompt.setModel(input.model)
              if (typeof input.enabled === "boolean") KikiPrompt.setEnabled(input.enabled)
            },
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...KikiPrompt.describe() })
      }),
    )

    yield* router.add(
      "GET",
      "/_kiki/agents",
      Effect.sync(() => json({ ok: true, ...KikiAgents.describe() })),
    )

    yield* router.add(
      "POST",
      "/_kiki/agents",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        const result = yield* Effect.result(
          Effect.try({
            try: () => KikiAgents.save(body),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...KikiAgents.describe() })
      }),
    )

    yield* router.add(
      "POST",
      "/_kiki/agents/remove",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        if (typeof body.id !== "string") return json({ ok: false, error: "id must be a string" }, { status: 400 })
        const result = yield* Effect.result(
          Effect.try({
            try: () => KikiAgents.remove(body.id),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...KikiAgents.describe() })
      }),
    )

    yield* router.add(
      "GET",
      "/_kiki/sessions/sources",
      Effect.gen(function* () {
        const { db } = yield* Database.Service
        const rows = yield* db
          .all<{ id: string }>(`SELECT "id" FROM main."session_v2"`)
          .pipe(Effect.catch(() => Effect.succeed([] as { id: string }[])))
        return json({ ok: true, kikicode: rows.map((row) => row.id) })
      }),
    )

    yield* router.add(
      "POST",
      "/_kiki/agents/builtin",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = yield* objectBody(request)
        if (typeof body === "string") return json({ ok: false, error: body }, { status: 400 })
        const result = yield* Effect.result(
          Effect.try({
            try: () => KikiAgents.setBuiltinEnabled(body),
            catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
          }),
        )
        if (result._tag === "Failure") return json({ ok: false, error: result.failure }, { status: 400 })
        return json({ ok: true, ...KikiAgents.describe() })
      }),
    )

  }),
)
