import { expect, test } from "bun:test"
import { App } from "@opencode/core/app"

test("formats app metadata as a user agent when spoofing is off", () => {
  withSpoofEnv("0", () => {
    expect(App.useragent(App.make({ name: "sdk", version: "1.2.3", channel: "beta" }))).toBe(
      "opencode/beta/1.2.3/sdk",
    )
  })
})

function withSpoofEnv(value: string, run: () => void) {
  const previous = process.env.KIKICODE_SPOOF
  process.env.KIKICODE_SPOOF = value
  try {
    run()
  } finally {
    if (previous === undefined) delete process.env.KIKICODE_SPOOF
    else process.env.KIKICODE_SPOOF = previous
  }
}

test("presents KikiCode builds as the latest upstream release", () => {
  withSpoofEnv("1", () => {
    expect(App.useragent(App.make({ name: "cli", version: "0.1.0-kiki.15", channel: "dev" }))).toBe(
      "opencode/latest/2.5.1/cli",
    )
  })
})

test("keeps the real user agent when version spoofing is disabled", () => {
  withSpoofEnv("0", () => {
    expect(App.useragent(App.make({ name: "cli", version: "0.1.0-kiki.15", channel: "dev" }))).toBe(
      "opencode/dev/0.1.0-kiki.15/cli",
    )
  })
})

test("spoofs any KikiCode build version unless disabled", () => {
  withSpoofEnv("1", () => {
    expect(App.useragent(App.make({ name: "cli", version: "2.3.0", channel: "latest" }))).toBe(
      "opencode/latest/2.5.1/cli",
    )
  })
})
