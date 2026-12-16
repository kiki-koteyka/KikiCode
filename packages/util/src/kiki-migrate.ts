export * as KikiMigrate from "./kiki-migrate.js"

// KikiCode data migration from OpenCode.
//
// Copies selected OpenCode user data into KikiCode's own isolated roots while
// treating the OpenCode directories as strictly read-only. Categories map to
// concrete files/directories:
//   settings   — opencode.json/jsonc, cli.json, tui.json (never service.json)
//   agents     — AGENTS.md and AGENTS/ (or agents/) markdown subagents
//   extensions — optional commands/skills/plugins/themes/modes/tools folders
//   models     — state model.json, session.json and latest/tui/*.json
//   prompts    — state prompt-history.jsonl
// Existing KikiCode files are backed up under <target config>/migrate-backup/
// before being replaced.

import fs from "node:fs"
import path from "node:path"
import { Database, type SQLQueryBindings } from "bun:sqlite"
import { roots } from "./global-roots.js"

export const CategoryIds = [
  "settings",
  "credentials",
  "sessions",
  "agents",
  "extensions",
  "models",
  "prompts",
] as const
export type MigrateCategoryId = (typeof CategoryIds)[number]

export type MigrateRoots = { config: string; state: string; data?: string }
export type MigrateLocations = { source: MigrateRoots; target: MigrateRoots }

export type MigrateItem = {
  id: string
  label: string
  detail?: string
  bytes?: number
}

export type MigrateItemSelection = Partial<Record<MigrateCategoryId, readonly string[]>>

export type MigratePlanCategory = {
  id: MigrateCategoryId
  available: boolean
  files: number
  bytes: number
  items: MigrateItem[]
}

export type MigratePlan = {
  source: MigrateRoots
  target: MigrateRoots
  categories: MigratePlanCategory[]
}

export type MigrateResultCategory = {
  id: MigrateCategoryId
  copied: number
  overwritten: number
  bytes: number
}

export type MigrateResult = {
  categories: MigrateResultCategory[]
  copied: number
  overwritten: number
  bytes: number
  backup?: string
}

type CopyEntry = { root: "config" | "state"; rel: string; from: string; bytes: number }

const SETTINGS_FILES = ["opencode.json", "opencode.jsonc", "cli.json", "tui.json"] as const
const EXTENSION_DIRS = [
  "command",
  "commands",
  "skill",
  "skills",
  "plugin",
  "plugins",
  "theme",
  "themes",
  "mode",
  "modes",
  "tool",
  "tools",
] as const

// SQLite tables imported from OpenCode's opencode.db. Both apps share these table schemas;
// credentials come from the auth tables, sessions from the session history tables.
// session_inbox (unconsumed work), jobs, events and OpenCode-only tables are intentionally skipped.
const CREDENTIAL_TABLES = ["account", "control_account", "account_state", "credential"] as const
const SESSION_TABLES = [
  "project",
  "project_directory",
  "workspace",
  "worktree",
  "permission",
  "blob",
  "instruction_blob",
  "session_v2",
  "session_message",
  "session_part",
  "blob_ref",
  "instruction_entry",
  "instruction_state",
] as const

function databaseTables(id: MigrateCategoryId): readonly string[] | undefined {
  if (id === "credentials") return CREDENTIAL_TABLES
  if (id === "sessions") return SESSION_TABLES
  return undefined
}

export function isCategoryId(value: string): value is MigrateCategoryId {
  return (CategoryIds as readonly string[]).includes(value)
}

export function defaultLocations(): MigrateLocations {
  const source = roots("opencode")
  const target = roots("kikicode")
  return {
    source: { config: source.config, state: source.state, data: source.data },
    target: { config: target.config, state: target.state, data: target.data },
  }
}

function statFile(file: string): fs.Stats | undefined {
  try {
    const stat = fs.statSync(file)
    return stat.isFile() ? stat : undefined
  } catch {
    return undefined
  }
}

function statDir(dir: string): fs.Stats | undefined {
  try {
    const stat = fs.statSync(dir)
    return stat.isDirectory() ? stat : undefined
  } catch {
    return undefined
  }
}

/** Files below `dir` as relative paths; symlinks are skipped to avoid escapes/loops. */
function listFiles(dir: string, prefix = ""): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files: string[] = []
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const rel = prefix ? path.join(prefix, entry.name) : entry.name
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...listFiles(full, rel))
    else if (entry.isFile()) files.push(rel)
  }
  return files
}

function addFile(entries: CopyEntry[], root: CopyEntry["root"], rel: string, from: string) {
  const stat = statFile(from)
  if (!stat) return
  entries.push({ root, rel, from, bytes: stat.size })
}

function addDir(entries: CopyEntry[], root: CopyEntry["root"], fromDir: string, targetRelDir: string) {
  for (const rel of listFiles(fromDir)) {
    addFile(entries, root, path.join(targetRelDir, rel), path.join(fromDir, rel))
  }
}

function collect(id: MigrateCategoryId, locations: MigrateLocations): CopyEntry[] {
  const { source } = locations
  const entries: CopyEntry[] = []
  if (id === "settings") {
    for (const name of SETTINGS_FILES) addFile(entries, "config", name, path.join(source.config, name))
    return entries
  }
  if (id === "agents") {
    addFile(entries, "config", "AGENTS.md", path.join(source.config, "AGENTS.md"))
    if (!statFile(path.join(source.config, "AGENTS.md"))) addFile(entries, "config", "AGENTS.md", path.join(source.config, "agents.md"))
    // OpenCode uses an AGENTS/ folder; KikiCode's native agent store reads agents/.
    const sourceAgents = ["AGENTS", "agents"].map((name) => path.join(source.config, name)).find((dir) => statDir(dir))
    if (sourceAgents) addDir(entries, "config", sourceAgents, "agents")
    return entries
  }
  if (id === "extensions") {
    for (const name of EXTENSION_DIRS) {
      const from = path.join(source.config, name)
      if (statDir(from)) addDir(entries, "config", from, name)
    }
    return entries
  }
  if (id === "models") {
    addFile(entries, "state", "model.json", path.join(source.state, "model.json"))
    addFile(entries, "state", "session.json", path.join(source.state, "session.json"))
    const tui = path.join(source.state, "latest", "tui")
    if (statDir(tui)) addDir(entries, "state", tui, path.join("latest", "tui"))
    return entries
  }
  if (id === "prompts") {
    addFile(entries, "state", "prompt-history.jsonl", path.join(source.state, "prompt-history.jsonl"))
  }
  return entries
}

function quoteId(name: string) {
  return `"${name.replaceAll('"', '""')}"`
}

function placeholders(count: number) {
  return Array.from({ length: count }, () => "?").join(", ")
}

function normalizeRel(rel: string) {
  return rel.split(path.sep).join("/")
}

function entryItemId(entry: CopyEntry) {
  return `${entry.root}:${normalizeRel(entry.rel)}`
}

function fileItems(entries: readonly CopyEntry[]): MigrateItem[] {
  return entries.map((entry) => ({
    id: entryItemId(entry),
    label: normalizeRel(entry.rel),
    detail: entry.root,
    bytes: entry.bytes,
  }))
}

function credentialItemId(table: string, values: readonly unknown[]) {
  return `${table}:${JSON.stringify(values.map((value) => String(value ?? "")))}`
}

function parseCredentialItemId(value: string) {
  const at = value.indexOf(":")
  if (at <= 0) return undefined
  try {
    const parsed = JSON.parse(value.slice(at + 1)) as unknown
    if (!Array.isArray(parsed)) return undefined
    return { table: value.slice(0, at), values: parsed.map((item) => String(item ?? "")) }
  } catch {
    return undefined
  }
}

function databaseFile(root: MigrateRoots, mode: "source" | "target" = "source") {
  if (!root.data) return undefined
  const explicit = mode === "target" ? process.env.OPENCODE_DB?.trim() : undefined
  if (explicit && explicit !== ":memory:") {
    return path.isAbsolute(explicit) ? explicit : path.resolve(root.data, explicit)
  }
  for (const name of ["opencode.db", "opencode-local.db"]) {
    const candidate = path.join(root.data, name)
    if (statFile(candidate)) return candidate
  }
  let candidates: string[] = []
  try {
    candidates = fs
      .readdirSync(root.data)
      .filter((name) => /^opencode-[A-Za-z0-9._-]+\.db$/.test(name))
      .sort()
  } catch {
    candidates = []
  }
  for (const name of candidates) {
    const candidate = path.join(root.data, name)
    if (statFile(candidate)) return candidate
  }
  return path.join(root.data, "opencode.db")
}

function hasTable(db: Database, table: string): boolean {
  return Boolean(db.query("SELECT 1 AS n FROM sqlite_master WHERE type = 'table' AND name = ?").get(table))
}

type ColumnInfo = { name: string; pk: number }

function tableInfo(db: Database, table: string): ColumnInfo[] {
  return db.query(`PRAGMA table_info(${quoteId(table)})`).all() as ColumnInfo[]
}

function keyOf(row: Record<string, unknown>, columns: readonly string[]) {
  return columns.map((name) => String(row[name] ?? "")).join("\u0000")
}

function valueBytes(value: unknown): number {
  if (value == null) return 0
  if (typeof value === "string") return Buffer.byteLength(value)
  if (value instanceof Uint8Array) return value.byteLength
  if (typeof value === "number") return 8
  return Buffer.byteLength(String(value))
}

function databasePlan(id: MigrateCategoryId, tables: readonly string[], source: MigrateRoots) {
  const file = databaseFile(source)
  if (!file || !statFile(file)) return { available: false, files: 0, bytes: 0, items: [] as MigrateItem[] }
  let db: Database | undefined
  try {
    db = new Database(file, { readonly: true })
    let files = 0
    for (const table of tables) {
      if (!hasTable(db, table)) continue
      const count = (db.query(`SELECT count(*) AS n FROM ${quoteId(table)}`).get() as { n: number }).n
      files += count
    }
    if (files === 0) return { available: false, files: 0, bytes: 0, items: [] as MigrateItem[] }
    let bytes = 0
    try {
      const names = tables.filter((table) => hasTable(db!, table))
      const marks = names.map(() => "?").join(", ")
      bytes = (db.query(`SELECT COALESCE(SUM(pgsize), 0) AS n FROM dbstat WHERE name IN (${marks})`).get(...names) as { n: number }).n
    } catch {
      for (const table of tables) {
        if (!hasTable(db, table)) continue
        const info = tableInfo(db, table)
        if (info.length === 0) continue
        const length = info.map((column) => `COALESCE(length(CAST(${quoteId(column.name)} AS BLOB)), 0)`).join(" + ")
        bytes += (db.query(`SELECT COALESCE(SUM(${length}), 0) AS n FROM ${quoteId(table)}`).get() as { n: number }).n
      }
    }
    return { available: files > 0, files, bytes, items: databaseItems(id, db) }
  } catch {
    return { available: false, files: 0, bytes: 0, items: [] as MigrateItem[] }
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

function databaseItems(id: MigrateCategoryId, db: Database): MigrateItem[] {
  if (id === "sessions") return sessionItems(db)
  if (id === "credentials") return credentialItems(db)
  return []
}

function sessionItems(db: Database): MigrateItem[] {
  if (!hasTable(db, "session_v2")) return []
  const info = tableInfo(db, "session_v2")
  const columns = new Set(info.map((column) => column.name))
  const timeColumn = columns.has("time_updated") ? "time_updated" : columns.has("time_created") ? "time_created" : undefined
  const timeSelect = timeColumn ? `${quoteId(timeColumn)} AS "item_time"` : 'NULL AS "item_time"'
  const order = timeColumn ? `${quoteId(timeColumn)} DESC` : '"id" DESC'
  const messages = hasTable(db, "session_message")
  const rows = db
    .query(
      messages
        ? `SELECT "id", "title", ${timeSelect}, (SELECT count(*) FROM "session_message" m WHERE m."session_id" = s."id") AS "messages" FROM "session_v2" s ORDER BY ${order}`
        : `SELECT "id", "title", ${timeSelect}, 0 AS "messages" FROM "session_v2" s ORDER BY ${order}`,
    )
    .all() as Array<{ id: unknown; title: unknown; item_time: unknown; messages: unknown }>
  return rows.map((row) => {
    const id = String(row.id ?? "")
    const title = typeof row.title === "string" ? row.title.trim() : ""
    const when =
      typeof row.item_time === "number" && Number.isFinite(row.item_time)
        ? new Date(row.item_time).toISOString().slice(0, 16).replace("T", " ")
        : ""
    const count = typeof row.messages === "number" && row.messages > 0 ? `${row.messages} messages` : ""
    return { id, label: title || id, detail: [count, when].filter(Boolean).join(" · ") || id }
  })
}

function credentialItems(db: Database): MigrateItem[] {
  const items: MigrateItem[] = []
  for (const table of CREDENTIAL_TABLES) {
    if (!hasTable(db, table)) continue
    const info = tableInfo(db, table)
    const pk = info
      .filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((column) => column.name)
    if (pk.length === 0) continue
    let rows: Array<Record<string, unknown>> = []
    try {
      rows = db.query(`SELECT * FROM ${quoteId(table)}`).all() as Array<Record<string, unknown>>
    } catch {
      continue
    }
    for (const row of rows) {
      const values = pk.map((name) => row[name])
      const text = (name: string) => (typeof row[name] === "string" ? (row[name] as string).trim() : "")
      const id = credentialItemId(table, values)
      if (table === "credential") {
        const integration = text("integration_id")
        const active = Number(row.active) === 1 ? "active" : ""
        items.push({
          id,
          label: text("label") || text("id") || "credential",
          detail: [integration, active].filter(Boolean).join(" · ") || "credential",
        })
      } else if (table === "account") {
        items.push({ id, label: text("email") || text("id") || "account", detail: text("url") || "account" })
      } else if (table === "control_account") {
        items.push({ id, label: text("email") || "control account", detail: text("url") || "control account" })
      } else {
        items.push({ id, label: `${table} ${values.map((value) => String(value ?? "")).join("/")}`, detail: table })
      }
    }
  }
  return items
}

function backupDatabase(locations: MigrateLocations, backupRoot: string): string {
  const file = databaseFile(locations.target, "target")
  if (!file || !statFile(file)) throw new Error("KikiCode database not found")
  const backup = path.join(backupRoot, "data", path.basename(file))
  fs.mkdirSync(path.dirname(backup), { recursive: true })
  const db = new Database(file)
  try {
    db.run("PRAGMA busy_timeout = 10000")
    db.run(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
  } finally {
    db.close()
  }
  return backup
}

type RowFilter = { sql: string; params: SQLQueryBindings[] }

function sessionRowFilters(source: Database, sessionIds: readonly string[]) {
  const filters = new Map<string, RowFilter>()
  const skip = new Set<string>()
  const marks = placeholders(sessionIds.length)
  const columns = new Map<string, Set<string>>()
  for (const table of [
    "session_v2",
    "session_message",
    "session_part",
    "blob_ref",
    "instruction_entry",
    "instruction_state",
    "project",
    "project_directory",
    "worktree",
    "permission",
    "workspace",
    "blob",
  ]) {
    if (!hasTable(source, table)) {
      skip.add(table)
      continue
    }
    columns.set(table, new Set(tableInfo(source, table).map((column) => column.name)))
  }
  const addIn = (table: string, column: string, values: readonly string[]) => {
    const names = columns.get(table)
    if (!names?.has(column)) {
      skip.add(table)
      return
    }
    filters.set(table, { sql: `${quoteId(column)} IN (${placeholders(values.length)})`, params: [...values] })
  }
  const unique = (values: readonly string[]) => [...new Set(values.filter(Boolean))]
  const sessionColumn = (table: string) => columns.get(table)?.has("session_id") && columns.get("session_v2")?.has("id")
  let projectIds: string[] = []
  let workspaceIds: string[] = []
  let blobHashes: string[] = []
  try {
    if (columns.get("session_v2")?.has("project_id")) {
      projectIds = unique(
        (source.query(`SELECT DISTINCT "project_id" FROM "session_v2" WHERE "id" IN (${marks})`).all(...sessionIds) as Array<{ project_id: unknown }>).map((row) =>
          String(row.project_id ?? ""),
        ),
      )
    }
    if (columns.get("session_v2")?.has("workspace_id")) {
      workspaceIds = unique(
        (source.query(`SELECT DISTINCT "workspace_id" FROM "session_v2" WHERE "id" IN (${marks})`).all(...sessionIds) as Array<{ workspace_id: unknown }>).map((row) =>
          String(row.workspace_id ?? ""),
        ),
      )
    }
    if (sessionColumn("blob_ref") && columns.get("blob_ref")?.has("hash")) {
      blobHashes = unique(
        (source.query(`SELECT DISTINCT "hash" FROM "blob_ref" WHERE "session_id" IN (${marks})`).all(...sessionIds) as Array<{ hash: unknown }>).map((row) =>
          String(row.hash ?? ""),
        ),
      )
    }
  } catch {
    projectIds = []
    workspaceIds = []
    blobHashes = []
  }
  addIn("session_v2", "id", sessionIds)
  for (const table of ["session_message", "session_part", "blob_ref", "instruction_entry", "instruction_state"]) {
    if (sessionColumn(table)) addIn(table, "session_id", sessionIds)
    else skip.add(table)
  }
  if (projectIds.length) {
    addIn("project", "id", projectIds)
    for (const table of ["project_directory", "worktree", "permission"]) addIn(table, "project_id", projectIds)
  } else {
    for (const table of ["project", "project_directory", "worktree", "permission"]) skip.add(table)
  }
  if (workspaceIds.length) addIn("workspace", "id", workspaceIds)
  else skip.add("workspace")
  if (blobHashes.length) addIn("blob", "hash", blobHashes)
  else skip.add("blob")
  return { filters, skip }
}

function credentialSelectionMap(source: Database, picked: readonly string[]) {
  const selected = new Map<string, Set<string>>()
  for (const item of picked) {
    const parsed = parseCredentialItemId(item)
    if (!parsed) continue
    const set = selected.get(parsed.table) ?? new Set<string>()
    set.add(parsed.values.join("\u0000"))
    selected.set(parsed.table, set)
  }
  const states = selected.get("account_state")
  if (states?.size && hasTable(source, "account_state") && hasTable(source, "account")) {
    const stateColumns = tableInfo(source, "account_state")
    if (stateColumns.some((column) => column.name === "active_account_id")) {
      const pk = stateColumns
        .filter((column) => column.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((column) => column.name)
      if (pk.length > 0) {
        const accounts = selected.get("account") ?? new Set<string>()
        try {
          for (const row of source.query(`SELECT * FROM "account_state"`).iterate() as Iterable<Record<string, unknown>>) {
            if (!states.has(keyOf(row, pk))) continue
            const active = row.active_account_id
            if (typeof active === "string" && active) accounts.add(active)
          }
        } catch {}
        if (accounts.size > 0) selected.set("account", accounts)
      }
    }
  }
  return selected
}

/** Upsert the selected OpenCode tables into KikiCode's own database. Source is read-only. */
function copyDatabase(id: MigrateCategoryId, tables: readonly string[], locations: MigrateLocations, picked?: readonly string[]) {
  const sourceFile = databaseFile(locations.source, "source")
  const targetFile = databaseFile(locations.target, "target")
  if (!sourceFile || !statFile(sourceFile)) throw new Error("OpenCode database not found")
  if (!targetFile || !statFile(targetFile)) throw new Error("KikiCode database not found")
  const source = new Database(sourceFile, { readonly: true })
  const target = new Database(targetFile)
  let copied = 0
  let overwritten = 0
  let bytes = 0
  try {
    target.run("PRAGMA busy_timeout = 10000")
    target.run("PRAGMA foreign_keys = ON")
    const sessionFilters = picked !== undefined && id === "sessions" ? sessionRowFilters(source, picked) : undefined
    const credentialSelection = picked !== undefined && id === "credentials" ? credentialSelectionMap(source, picked) : undefined
    const write = target.transaction(() => {
      for (const table of tables) {
        if (!hasTable(source, table) || !hasTable(target, table)) continue
        if (sessionFilters?.skip.has(table)) continue
        const sourceInfo = tableInfo(source, table)
        const targetInfo = tableInfo(target, table)
        const targetNames = new Set(targetInfo.map((column) => column.name))
        const columns = sourceInfo.map((column) => column.name).filter((name) => targetNames.has(name))
        if (columns.length === 0) continue
        const pk = targetInfo
          .filter((column) => column.pk > 0)
          .sort((a, b) => a.pk - b.pk)
          .map((column) => column.name)
          .filter((name) => columns.includes(name))
        if (pk.length === 0) throw new Error(`table ${table} has no primary key`)

        const existing = new Set<string>()
        const pkList = pk.map(quoteId).join(", ")
        for (const row of target.query(`SELECT ${pkList} FROM ${quoteId(table)}`).iterate() as Iterable<Record<string, unknown>>) {
          existing.add(keyOf(row, pk))
        }

        const rest = columns.filter((name) => !pk.includes(name))
        const update = rest.length
          ? `DO UPDATE SET ${rest.map((name) => `${quoteId(name)} = excluded.${quoteId(name)}`).join(", ")}`
          : "DO NOTHING"
        const insert = target.query<unknown, SQLQueryBindings[]>(
          `INSERT INTO ${quoteId(table)} (${columns.map(quoteId).join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ON CONFLICT(${pk.map(quoteId).join(", ")}) ${update}`,
        )
        const filter = sessionFilters?.filters.get(table)
        const select = `SELECT ${columns.map(quoteId).join(", ")} FROM ${quoteId(table)}${filter ? ` WHERE ${filter.sql}` : ""}`
        const statement = source.query(select)
        const rows = filter
          ? (statement.iterate(...filter.params) as Iterable<Record<string, unknown>>)
          : (statement.iterate() as Iterable<Record<string, unknown>>)
        for (const row of rows) {
          if (credentialSelection) {
            const allowed = credentialSelection.get(table)
            if (!allowed || allowed.size === 0) continue
            if (!allowed.has(keyOf(row, pk))) continue
          }
          const values = columns.map((name) => row[name] as SQLQueryBindings)
          const key = keyOf(row, pk)
          if (existing.has(key)) overwritten += 1
          else existing.add(key)
          insert.run(...values)
          copied += 1
          for (const value of values) bytes += valueBytes(value)
        }
      }
    })
    write()
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    throw new Error(`failed to import ${id} from OpenCode database: ${message}`)
  } finally {
    try {
      source.close()
    } catch {}
    try {
      target.close()
    } catch {}
  }
  return { copied, overwritten, bytes }
}

/** Read-only scan of the OpenCode roots. Never creates or modifies files. */
export function plan(locations: MigrateLocations = defaultLocations()): MigratePlan {
  return {
    source: { ...locations.source },
    target: { ...locations.target },
    categories: CategoryIds.map((id) => {
      const tables = databaseTables(id)
      if (tables) return { id, ...databasePlan(id, tables, locations.source) }
      const entries = collect(id, locations)
      return {
        id,
        available: entries.length > 0,
        files: entries.length,
        bytes: entries.reduce((total, entry) => total + entry.bytes, 0),
        items: fileItems(entries),
      }
    }),
  }
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-")
}

/**
 * Copy the selected categories into the target KikiCode roots. Source files are
 * only read. Any existing destination file is backed up first under
 * `<target.config>/migrate-backup/<timestamp>/<root>/<relative path>`.
 */
export function run(
  selected: readonly string[],
  locations: MigrateLocations = defaultLocations(),
  selection?: MigrateItemSelection,
): MigrateResult {
  if (!Array.isArray(selected) || selected.length === 0) throw new Error("select at least one category")
  if (selection !== undefined) {
    if (!selection || typeof selection !== "object" || Array.isArray(selection)) {
      throw new Error("item selection must be an object of category ids")
    }
    for (const [key, value] of Object.entries(selection)) {
      if (!isCategoryId(key)) throw new Error(`unknown migrate category: ${key}`)
      if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) {
        throw new Error(`items for ${key} must be an array of item ids`)
      }
    }
  }
  const ids: MigrateCategoryId[] = []
  for (const raw of selected) {
    if (!isCategoryId(raw)) throw new Error(`unknown migrate category: ${raw}`)
    if (!ids.includes(raw)) ids.push(raw)
  }

  const backupRoot = path.join(locations.target.config, "migrate-backup", timestamp())
  const categories: MigrateResultCategory[] = []
  let copied = 0
  let overwritten = 0
  let bytes = 0
  let databaseBackedUp = false

  if (ids.some((id) => databaseTables(id) !== undefined)) {
    const sourceFile = databaseFile(locations.source)
    const targetFile = databaseFile(locations.target)
    if (!sourceFile || !statFile(sourceFile)) throw new Error("OpenCode database not found")
    if (!targetFile || !statFile(targetFile)) throw new Error("KikiCode database not found")
    backupDatabase(locations, backupRoot)
    databaseBackedUp = true
  }

  for (const id of ids) {
    const picked = selection?.[id]
    if (picked !== undefined && picked.length === 0) throw new Error(`select at least one item for ${id}`)
    const tables = databaseTables(id)
    if (tables) {
      const tablesPicked = picked === undefined ? undefined : [...new Set(picked)]
      const outcome = copyDatabase(id, tables, locations, tablesPicked)
      copied += outcome.copied
      overwritten += outcome.overwritten
      bytes += outcome.bytes
      categories.push({ id, ...outcome })
      continue
    }
    const allEntries = collect(id, locations)
    let entries = allEntries
    if (picked !== undefined) {
      const wanted = new Set(picked)
      const known = new Set(allEntries.map(entryItemId))
      for (const item of wanted) {
        if (!known.has(item)) throw new Error(`unknown migrate item for ${id}: ${item}`)
      }
      entries = allEntries.filter((entry) => wanted.has(entryItemId(entry)))
    }
    let categoryCopied = 0
    let categoryOverwritten = 0
    let categoryBytes = 0
    for (const entry of entries) {
      const targetRoot = entry.root === "config" ? locations.target.config : locations.target.state
      const destination = path.join(targetRoot, entry.rel)
      try {
        fs.mkdirSync(path.dirname(destination), { recursive: true })
        if (statFile(destination)) {
          const backup = path.join(backupRoot, entry.root, entry.rel)
          fs.mkdirSync(path.dirname(backup), { recursive: true })
          fs.copyFileSync(destination, backup)
          categoryOverwritten += 1
        }
        fs.copyFileSync(entry.from, destination)
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        throw new Error(`failed to copy ${entry.rel}: ${message}`)
      }
      categoryCopied += 1
      categoryBytes += entry.bytes
    }
    copied += categoryCopied
    overwritten += categoryOverwritten
    bytes += categoryBytes
    categories.push({ id, copied: categoryCopied, overwritten: categoryOverwritten, bytes: categoryBytes })
  }

  const result: MigrateResult = { categories, copied, overwritten, bytes }
  if (overwritten > 0 || databaseBackedUp) result.backup = backupRoot
  return result
}
