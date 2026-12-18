import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "KikiCode Dev",
    appID: "com.kikicode.desktop.dev",
    appUserModelID: "com.kikicode.desktop.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "KikiCode Beta",
    appID: "com.kikicode.desktop.beta",
    appUserModelID: "com.kikicode.desktop.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "KikiCode",
    appID: "com.kikicode.desktop",
    appUserModelID: "com.kikicode.desktop",
  },
  {
    channel: "local",
    packaged: false,
    appName: "KikiCode Dev",
    appID: "com.kikicode.desktop.dev",
    appUserModelID: "com.kikicode.desktop.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "KikiCode Dev",
    appID: "com.kikicode.desktop.dev",
    appUserModelID: "com.kikicode.desktop.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe = "C:\\Users\\user\\AppData\\Local\\Programs\\com.kikicode.desktop.dev\\KikiCode Dev.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "com.kikicode.desktop.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "COM.KIKICODE.DESKTOP.DEV", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "com.kikicode.desktop.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "com.kikicode.desktop.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "com.kikicode.desktop.dev", installedExe)).toBe(expected)
})
