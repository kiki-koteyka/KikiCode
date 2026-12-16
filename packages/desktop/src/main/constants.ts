import { app } from "electron"

type Channel = "local" | "dev" | "beta" | "prod"

const raw = import.meta.env.OPENCODE_CHANNEL

export const CHANNEL: Channel = raw === "local" || raw === "dev" || raw === "beta" || raw === "prod" ? raw : "dev"

export const VERSION = app.isPackaged ? app.getVersion() : (process.env.OPENCODE_VERSION ?? app.getVersion())

const appNames: Record<string, string> = {
  dev: "KikiCode Dev",
  beta: "KikiCode Beta",
  prod: "KikiCode",
}

const appIDs: Record<string, string> = {
  dev: "com.kikicode.desktop.dev",
  beta: "com.kikicode.desktop.beta",
  prod: "com.kikicode.desktop",
}

// Local renderer/server mode keeps the dev application identity.
export const APP_NAME = app.isPackaged ? appNames[CHANNEL] : "KikiCode Dev"

export const APP_ID = app.isPackaged ? appIDs[CHANNEL] : "com.kikicode.desktop.dev"
