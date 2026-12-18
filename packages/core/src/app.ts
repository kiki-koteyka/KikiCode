export * as App from "./app.js"

import { Context, Layer } from "effect"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { spoofEnabled, upstreamVersion } from "@opencode/util/kiki-upstream"

export interface Info {
  readonly name: string
  readonly version: string
  readonly channel: string
}

export class Service extends Context.Service<Service, Info>()("@opencode/App") {}

export function make(input: Partial<Info> = {}): Info {
  return {
    name: input.name ?? "opencode",
    version: input.version ?? "unknown",
    channel: input.channel ?? "unknown",
  }
}

// KikiCode builds keep their own semver (0.1.0-kiki.N) for the CLI and API, but
// opencode.ai's free-model gateway rejects older client versions with HTTP 426
// UpgradeRequired ("Update OpenCode to the latest version to use free models.").
// Present the latest upstream release identity in outbound User-Agent headers;
// the version is refreshed from the npm registry in kiki-upstream.ts and can be
// overridden with KIKICODE_SPOOF_VERSION.
export function useragent(app: Info) {
  if (spoofEnabled()) {
    return `opencode/latest/${upstreamVersion()}/${app.name}`
  }
  return `opencode/${app.channel}/${app.version}/${app.name}`
}

export const layer = (input?: Partial<Info>) => Layer.succeed(Service, make(input))

export const configured = (input?: Partial<Info>) =>
  makeGlobalNode({ service: Service, layer: layer(input), deps: [] })

export const node = configured()
