// KikiCode session sources: exposes the OpenCode database read-write inside the KikiCode server connection.
//
// The server keeps one SQLite connection. When its main database is KikiCode's own file and an OpenCode
// database exists next to it, this module ATTACHes the OpenCode file as `oc`, shadows the shared tables
// with TEMP VIEWs (main rows win on key collisions) and installs INSTEAD OF triggers that route writes:
// rows belonging to an OpenCode session (or project/credential that only exists there) go to `oc`, new
// rows go to `main`. Drizzle never sees the difference.
//
// SQLite refuses ON CONFLICT clauses on views, so `rewriteSQL` sends those statements to sibling views
// (`__kiki_ignore_<table>` / `__kiki_upsert_<table>`) whose triggers implement DO NOTHING / DO UPDATE
// against the real table.

export * as KikiSources from "./kiki-sources.js"

import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)"

type Route = "session" | "project" | "pk" | "main" | "both"

type Upsert = {
  /** Suffix appended to `__kiki_upsert_<table>` (the default uses no suffix). */
  name?: string
  target: readonly string[]
  set: readonly string[]
  where?: string
  /** Run the main statement unconditionally and the oc statement only when the row already exists in oc. */
  mainAlways?: boolean
}

type TableSpec = {
  name: string
  columns: readonly string[]
  pk: readonly string[]
  insert: Route
  ignore?: Route
  upsert?: readonly Upsert[]
  /** Fallback expressions for NOT NULL columns with defaults when the outer insert omits them. */
  fallbacks?: Readonly<Record<string, string>>
}

const TIMESTAMP_FALLBACK = NOW_MS

const TABLES: readonly TableSpec[] = [
  {
    name: "session_v2",
    columns: [
      "id",
      "project_id",
      "workspace_id",
      "parent_id",
      "fork_session_id",
      "fork_boundary",
      "slug",
      "directory",
      "path",
      "title",
      "version",
      "share_url",
      "summary_additions",
      "summary_deletions",
      "summary_files",
      "summary_diffs",
      "metadata",
      "cost",
      "tokens_input",
      "tokens_output",
      "tokens_reasoning",
      "tokens_cache_read",
      "tokens_cache_write",
      "revert",
      "permission",
      "agent",
      "model",
      "time_created",
      "time_updated",
      "time_busy",
      "time_idle",
      "time_viewed",
      "idle_outcome",
      "time_compacting",
      "time_archived",
      "time_suspended",
      "resume_attempts",
    ],
    pk: ["id"],
    insert: "main",
    ignore: "pk",
    fallbacks: {
      cost: "0",
      tokens_input: "0",
      tokens_output: "0",
      tokens_reasoning: "0",
      tokens_cache_read: "0",
      tokens_cache_write: "0",
      resume_attempts: "0",
      time_created: TIMESTAMP_FALLBACK,
      time_updated: TIMESTAMP_FALLBACK,
    },
  },
  {
    name: "session_message",
    columns: ["id", "session_id", "type", "seq", "time_created", "time_updated", "data"],
    pk: ["id"],
    insert: "session",
    fallbacks: { time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
  {
    name: "session_part",
    columns: ["message_id", "session_id", "ordinal", "type", "call_id", "time_created", "time_updated", "data"],
    pk: ["message_id", "ordinal"],
    insert: "session",
    fallbacks: { time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
  {
    name: "session_inbox",
    columns: ["id", "session_id", "type", "payload", "delivery", "wake_on_restart", "enqueued_seq", "time_created"],
    pk: ["id"],
    insert: "session",
    ignore: "session",
    fallbacks: { time_created: TIMESTAMP_FALLBACK, wake_on_restart: "0" },
  },
  {
    name: "instruction_state",
    columns: ["session_id", "epoch_start", "through_seq", "initial_values", "current_values"],
    pk: ["session_id"],
    insert: "session",
    ignore: "session",
  },
  {
    name: "instruction_entry",
    columns: ["session_id", "key", "value", "removed", "time_created", "time_updated"],
    pk: ["session_id", "key"],
    insert: "session",
    upsert: [{ target: ["session_id", "key"], set: ["value", "removed", "time_updated"] }],
    fallbacks: {
      removed: "0",
      time_created: TIMESTAMP_FALLBACK,
      time_updated: TIMESTAMP_FALLBACK,
    },
  },
  {
    name: "instruction_blob",
    columns: ["hash", "value"],
    pk: ["hash"],
    insert: "both",
    ignore: "both",
  },
  {
    name: "permission",
    columns: ["id", "project_id", "action", "resource", "time_created", "time_updated"],
    pk: ["id"],
    insert: "pk",
    ignore: "pk",
    fallbacks: { time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
  {
    name: "project",
    columns: [
      "id",
      "worktree",
      "vcs",
      "name",
      "icon_url",
      "icon_url_override",
      "icon_color",
      "time_created",
      "time_updated",
      "time_initialized",
      "time_active",
      "time_archived",
      "sandboxes",
      "commands",
    ],
    pk: ["id"],
    insert: "pk",
    upsert: [
      {
        target: ["id"],
        set: ["vcs"],
        where: `"vcs" IS NOT excluded."vcs"`,
        mainAlways: true,
      },
    ],
    fallbacks: {
      time_created: TIMESTAMP_FALLBACK,
      time_updated: TIMESTAMP_FALLBACK,
      time_active: "0",
      sandboxes: "'[]'",
    },
  },
  {
    name: "project_directory",
    columns: ["project_id", "directory", "type", "strategy", "time_created"],
    pk: ["project_id", "directory"],
    insert: "pk",
    fallbacks: { time_created: TIMESTAMP_FALLBACK },
  },
  {
    name: "workspace",
    columns: ["id", "provider", "binding", "created_at", "last_used_at"],
    pk: ["id"],
    insert: "pk",
    ignore: "pk",
    fallbacks: { created_at: TIMESTAMP_FALLBACK, last_used_at: TIMESTAMP_FALLBACK },
  },
  {
    name: "worktree",
    columns: ["project_id", "directory", "strategy", "time_created"],
    pk: ["project_id", "directory"],
    insert: "pk",
    ignore: "pk",
    upsert: [
      {
        target: ["project_id", "directory"],
        set: ["strategy"],
      },
      {
        name: "claim",
        target: ["project_id", "directory"],
        set: ["strategy"],
        where: `excluded."strategy" IS NOT NULL AND "strategy" IS NULL`,
      },
    ],
    fallbacks: { time_created: TIMESTAMP_FALLBACK },
  },
  {
    name: "blob",
    columns: ["hash", "mime", "bytes", "width", "height", "data", "time_created"],
    pk: ["hash"],
    insert: "both",
    ignore: "both",
    fallbacks: { time_created: TIMESTAMP_FALLBACK },
  },
  {
    name: "blob_ref",
    columns: ["session_id", "message_id", "hash", "seq"],
    pk: ["session_id", "message_id", "hash"],
    insert: "session",
    upsert: [{ target: ["session_id", "message_id", "hash"], set: ["seq"] }],
  },
  {
    name: "job",
    columns: [
      "notification_id",
      "id",
      "session_id",
      "child_session_id",
      "kind",
      "title",
      "status",
      "output",
      "error",
      "recovery",
      "time_created",
      "time_updated",
    ],
    pk: ["notification_id"],
    insert: "session",
    upsert: [
      {
        target: ["notification_id"],
        set: ["status", "output", "error", "recovery", "time_updated"],
      },
    ],
    fallbacks: { time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
  {
    name: "credential",
    columns: [
      "id",
      "integration_id",
      "label",
      "value",
      "connector_id",
      "method_id",
      "active",
      "time_created",
      "time_updated",
    ],
    pk: ["id"],
    insert: "pk",
    fallbacks: { time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
  {
    name: "account",
    columns: ["id", "email", "url", "access_token", "refresh_token", "token_expiry", "time_created", "time_updated"],
    pk: ["id"],
    insert: "pk",
    fallbacks: { time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
  {
    name: "account_state",
    columns: ["id", "active_account_id", "active_org_id"],
    pk: ["id"],
    insert: "pk",
  },
  {
    name: "control_account",
    columns: [
      "email",
      "url",
      "access_token",
      "refresh_token",
      "token_expiry",
      "active",
      "time_created",
      "time_updated",
    ],
    pk: ["email", "url"],
    insert: "pk",
    fallbacks: { active: "0", time_created: TIMESTAMP_FALLBACK, time_updated: TIMESTAMP_FALLBACK },
  },
]

export function requiredTables() {
  return TABLES.map((spec) => spec.name)
}

export function tableDefinitions() {
  return TABLES.map((spec) => ({ name: spec.name, columns: spec.columns, pk: spec.pk }))
}

export function opencodeDatabasePath() {
  const explicit = process.env.KIKICODE_OPENCODE_DB?.trim()
  if (explicit) return path.resolve(explicit)
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share")
  const dir = path.join(dataHome, "opencode")
  for (const name of ["opencode.db", "opencode-local.db"]) {
    const candidate = path.join(dir, name)
    if (existsSync(candidate)) return candidate
  }
  return path.join(dir, "opencode.db")
}

export function isKikiMainDatabase(filename: string, dataDir: string) {
  if (!filename || filename === ":memory:") return false
  const normalize = (value: string) => {
    const resolved = path.resolve(value)
    return process.platform === "win32" ? resolved.toLowerCase() : resolved
  }
  const resolved = path.resolve(filename)
  if (normalize(path.dirname(resolved)) !== normalize(dataDir)) return false
  const base = path.basename(resolved)
  return base === "opencode.db" || base === "opencode-local.db" || /^opencode-[A-Za-z0-9._-]+\.db$/.test(base)
}

export function attachStatement(opencodePath: string) {
  const escaped = path.resolve(opencodePath).replaceAll("'", "''")
  return `ATTACH DATABASE '${escaped}' AS oc`
}

const q = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`
const colList = (columns: readonly string[]) => columns.map(q).join(", ")

function valueExpr(spec: TableSpec, column: string) {
  const fallback = spec.fallbacks?.[column]
  const value = `NEW.${q(column)}`
  return fallback === undefined ? value : `COALESCE(${value}, ${fallback})`
}

function pkNewMatch(spec: TableSpec, alias: string) {
  return spec.pk.map((column) => `${alias}.${q(column)} = NEW.${q(column)}`).join(" AND ")
}

function routeOc(spec: TableSpec, route: Route): string {
  if (route === "both") return "1"
  if (route === "main") return "0"
  if (route === "session") {
    const exists = (schema: string) =>
      `EXISTS (SELECT 1 FROM ${schema}.${q("session_v2")} AS s WHERE s.${q("id")} = NEW.${q("session_id")})`
    return `(${exists("oc")} AND NOT ${exists("main")})`
  }
  if (route === "project") {
    const exists = (schema: string) =>
      `EXISTS (SELECT 1 FROM ${schema}.${q("project")} AS p WHERE p.${q("id")} = NEW.${q("project_id")})`
    return `(${exists("oc")} AND NOT ${exists("main")})`
  }
  const exists = (schema: string) =>
    `EXISTS (SELECT 1 FROM ${schema}.${q(spec.name)} AS x WHERE ${pkNewMatch(spec, "x")})`
  return `(${exists("oc")} AND NOT ${exists("main")})`
}

function insertInto(
  db: "main" | "oc",
  spec: TableSpec,
  options: { orIgnore?: boolean; where?: string; conflict?: string; ocCols?: OcColumns } = {},
) {
  const verb = options.orIgnore ? "INSERT OR IGNORE INTO" : "INSERT INTO"
  const where = options.where ? ` WHERE ${options.where}` : ""
  const conflict = options.conflict ? ` ${options.conflict}` : ""
  const columns = db === "oc" && options.ocCols ? spec.columns.filter((column) => hasOcColumn(spec, column, options.ocCols)) : spec.columns
  const values = columns.map((column) => valueExpr(spec, column)).join(", ")
  return `${verb} ${db}.${q(spec.name)} (${colList(columns)}) SELECT ${values}${where}${conflict};`
}

function routeInserts(
  spec: TableSpec,
  route: Route,
  options: { orIgnore?: boolean; ocCols?: OcColumns } = {},
): string[] {
  const orIgnore = options.orIgnore
  const ocCols = options.ocCols
  if (route === "both") {
    return [insertInto("main", spec, { orIgnore, ocCols }), insertInto("oc", spec, { orIgnore, ocCols })]
  }
  const oc = routeOc(spec, route)
  if (oc === "0") return [insertInto("main", spec, { orIgnore })]
  if (oc === "1") return [insertInto("oc", spec, { orIgnore, ocCols })]
  return [
    insertInto("oc", spec, { orIgnore, where: oc, ocCols }),
    insertInto("main", spec, { orIgnore, where: `NOT (${oc})` }),
  ]
}

function upsertViewName(spec: TableSpec, upsert: Upsert) {
  return `__kiki_upsert_${spec.name}${upsert.name ? `_${upsert.name}` : ""}`
}

function upsertInsert(db: "main" | "oc", spec: TableSpec, upsert: Upsert, where: string, ocCols?: OcColumns) {
  const target = upsert.target.map(q).join(", ")
  const setColumns = db === "oc" && ocCols ? upsert.set.filter((column) => hasOcColumn(spec, column, ocCols) && spec.columns.includes(column)) : upsert.set
  const set = setColumns.map((column) => `${q(column)} = excluded.${q(column)}`).join(", ")
  const condition = upsert.where ? ` WHERE ${upsert.where}` : ""
  const base = insertInto(db, spec, { where, ocCols }).replace(/;$/, "")
  if (!set) return `${base} ON CONFLICT (${target}) DO NOTHING;`
  return `${base} ON CONFLICT (${target}) DO UPDATE SET ${set}${condition};`
}

function upsertStatements(spec: TableSpec, upsert: Upsert, ocCols?: OcColumns) {
  const view = upsertViewName(spec, upsert)
  const out = [`CREATE TEMP VIEW ${q(view)} AS SELECT ${colList(spec.columns)} FROM main.${q(spec.name)} WHERE 0;`]
  const body: string[] = []
  if (upsert.mainAlways) {
    body.push(upsertInsert("main", spec, upsert, "1"))
    const existsOc = `EXISTS (SELECT 1 FROM oc.${q(spec.name)} AS x WHERE ${pkNewMatch(spec, "x")})`
    body.push(upsertInsert("oc", spec, upsert, existsOc, ocCols))
  } else {
    const oc = routeOc(spec, spec.insert)
    if (oc === "0") body.push(upsertInsert("main", spec, upsert, "1"))
    else if (oc === "1") body.push(upsertInsert("oc", spec, upsert, "1", ocCols))
    else {
      body.push(upsertInsert("oc", spec, upsert, oc, ocCols))
      body.push(upsertInsert("main", spec, upsert, `NOT (${oc})`))
    }
  }
  out.push(
    `CREATE TEMP TRIGGER ${q(`__kiki_${view}_insert`)} INSTEAD OF INSERT ON ${q(view)} BEGIN\n  ${body.join("\n  ")}\nEND;`,
  )
  return out
}

export function tableStatements(spec: TableSpec, ocCols?: OcColumns): string[] {
  const table = q(spec.name)
  const out: string[] = []
  const pkMatchesMain = spec.pk.map((column) => `m.${q(column)} = o.${q(column)}`).join(" AND ")
  const ocColumns = spec.columns
    .map((column) => {
      if (hasOcColumn(spec, column, ocCols)) return `o.${q(column)}`
      const fallback = spec.fallbacks?.[column] ?? "NULL"
      return `${fallback} AS ${q(column)}`
    })
    .join(", ")

  // Main view: main rows first, then oc rows whose primary key is not present in main.
  out.push(
    `CREATE TEMP VIEW ${table} AS SELECT ${colList(spec.columns)} FROM main.${table} UNION ALL SELECT ${ocColumns} FROM oc.${table} AS o WHERE NOT EXISTS (SELECT 1 FROM main.${table} AS m WHERE ${pkMatchesMain});`,
  )

  // Plain INSERT ... VALUES (no ON CONFLICT in the outer statement).
  const plain = routeInserts(spec, spec.insert, { ocCols })
  out.push(
    `CREATE TEMP TRIGGER ${q(`__kiki_insert_${spec.name}`)} INSTEAD OF INSERT ON ${table} BEGIN\n  ${plain.join(
      "\n  ",
    )}\nEND;`,
  )

  // UPDATE and DELETE apply to whichever database holds the old row; rows are keyed so both are safe.
  const updates: string[] = []
  const mainSet = spec.columns.filter((column) => !spec.pk.includes(column))
  if (mainSet.length > 0) {
    const set = mainSet.map((column) => `${q(column)} = NEW.${q(column)}`).join(", ")
    const where = spec.pk.map((column) => `${q(column)} = OLD.${q(column)}`).join(" AND ")
    updates.push(`UPDATE main.${table} SET ${set} WHERE ${where};`)
  }
  const ocSet = mainSet.filter((column) => hasOcColumn(spec, column, ocCols))
  if (ocSet.length > 0) {
    const set = ocSet.map((column) => `${q(column)} = NEW.${q(column)}`).join(", ")
    const where = spec.pk.map((column) => `${q(column)} = OLD.${q(column)}`).join(" AND ")
    updates.push(`UPDATE oc.${table} SET ${set} WHERE ${where};`)
  }
  if (updates.length > 0) {
    out.push(
      `CREATE TEMP TRIGGER ${q(`__kiki_update_${spec.name}`)} INSTEAD OF UPDATE ON ${table} BEGIN\n  ${updates.join(
        "\n  ",
      )}\nEND;`,
    )
  }

  const deletes = (["main", "oc"] as const).map((db) => {
    const where = spec.pk.map((column) => `${q(column)} = OLD.${q(column)}`).join(" AND ")
    return `DELETE FROM ${db}.${table} WHERE ${where};`
  })
  out.push(
    `CREATE TEMP TRIGGER ${q(`__kiki_delete_${spec.name}`)} INSTEAD OF DELETE ON ${table} BEGIN\n  ${deletes.join(
      "\n  ",
    )}\nEND;`,
  )

  // ON CONFLICT DO NOTHING outer statements land on a sibling view whose trigger ignores conflicts.
  if (spec.ignore) {
    const view = `__kiki_ignore_${spec.name}`
    out.push(`CREATE TEMP VIEW ${q(view)} AS SELECT ${colList(spec.columns)} FROM main.${table} WHERE 0;`)
    const ignore = routeInserts(spec, spec.ignore, { orIgnore: true, ocCols })
    out.push(
      `CREATE TEMP TRIGGER ${q(`__kiki_${view}_insert`)} INSTEAD OF INSERT ON ${q(view)} BEGIN\n  ${ignore.join(
        "\n  ",
      )}\nEND;`,
    )
  }

  for (const upsert of spec.upsert ?? []) out.push(...upsertStatements(spec, upsert, ocCols))
  return out
}

export function installStatements(names?: readonly string[], ocCols?: OcColumns) {
  if (!names) return TABLES.flatMap((spec) => tableStatements(spec, ocCols))
  const specs = [...new Set(names)].flatMap((name) => {
    const spec = SHADOWED.get(name)
    return spec ? [spec] : []
  })
  return specs.flatMap((spec) => tableStatements(spec, ocCols))
}

const SHADOWED = new Map(TABLES.map((spec) => [spec.name, spec] as const))

/** Columns present in the attached `oc` database per shadowed table (older OpenCode schemas may lack newer columns). */
export type OcColumns = Readonly<Record<string, ReadonlySet<string>>>

function hasOcColumn(spec: TableSpec, column: string, ocCols?: OcColumns) {
  if (!ocCols) return true
  const cols = ocCols[spec.name]
  return cols ? cols.has(column) : true
}

function skipQuoted(input: string, index: number) {
  const quote = input[index]!
  let next = index + 1
  while (next < input.length) {
    if (input[next] === quote) {
      if (input[next + 1] === quote) {
        next += 2
        continue
      }
      return next + 1
    }
    next++
  }
  return input.length
}

/**
 * Rewrites INSERT statements that carry an ON CONFLICT clause for a shadowed table so SQLite accepts
 * them on the view: the table name becomes the sibling upsert/ignore view and the conflict clause is
 * removed (the trigger on that view performs the conflict action against the real table).
 */
function placeholderCount(input: string, start = 0, end = input.length) {
  let count = 0
  let index = start
  while (index < end) {
    const char = input[index]!
    if (char === "'" || char === '"' || char === "`") {
      index = skipQuoted(input.slice(0, end), index)
      continue
    }
    if (char === "?") count++
    index++
  }
  return count
}

type Rewritten = {
  sql: string
  prefixParams: number
  droppedParams: number
}

function analyze(input: string): Rewritten | undefined {
  if (!/\bon\s+conflict\b/i.test(input)) return undefined
  const head = /^\s*insert\s+into\s+/i.exec(input)
  if (!head) return undefined
  const prefixLen = head[0].length
  const token = /^(?:"((?:[^"]|"")+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_]*))/.exec(input.slice(prefixLen))
  if (!token) return undefined
  const table = token[1]?.replaceAll('""', '"') ?? token[2] ?? token[3] ?? token[4]
  if (!table) return undefined
  const spec = SHADOWED.get(table)
  if (!spec) return undefined

  let depth = 0
  let conflictStart = -1
  let returningStart = -1
  let index = prefixLen + token[0].length
  while (index < input.length) {
    const char = input[index]!
    if (char === "'" || char === '"' || char === "`") {
      index = skipQuoted(input, index)
      continue
    }
    if (char === "(") {
      depth++
      index++
      continue
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1)
      index++
      continue
    }
    if (depth === 0 && (index === 0 || /\s/.test(input[index - 1]!))) {
      if (conflictStart === -1) {
        const match = /^on\s+conflict\b/i.exec(input.slice(index))
        if (match && /\s/.test(input[index + match[0].length] ?? " ")) {
          conflictStart = index
          index += match[0].length
          continue
        }
      } else {
        const match = /^returning\b/i.exec(input.slice(index))
        if (match && /\s/.test(input[index + match[0].length] ?? " ")) {
          returningStart = index
          break
        }
      }
    }
    index++
  }
  if (conflictStart === -1) return undefined

  const clauseEnd = returningStart === -1 ? input.length : returningStart
  const clause = input.slice(conflictStart, clauseEnd)
  let view: string | undefined
  if (/\bdo\s+update\b/i.test(clause)) {
    const upserts = spec.upsert ?? []
    if (upserts.length === 1) view = upsertViewName(spec, upserts[0]!)
    else if (upserts.length > 1) {
      const named = /\bwhere\b/i.test(clause)
        ? (upserts.find((item) => item.name) ?? upserts[0]!)
        : (upserts.find((item) => !item.name) ?? upserts[0]!)
      view = upsertViewName(spec, named)
    }
  } else if (/\bdo\s+nothing\b/i.test(clause) && spec.ignore) {
    view = `__kiki_ignore_${spec.name}`
  }
  if (!view) return undefined

  const before = input.slice(0, prefixLen) + q(view) + input.slice(prefixLen + token[0].length, conflictStart).trimEnd()
  const sql = returningStart === -1 ? before : `${before} ${input.slice(returningStart).trimStart()}`
  return {
    sql,
    prefixParams: placeholderCount(input, 0, conflictStart),
    droppedParams: placeholderCount(input, conflictStart, clauseEnd),
  }
}

export function rewriteSQL(input: string): string {
  return analyze(input)?.sql ?? input
}

let sourcesActive = false

/** Whether this process installed the OpenCode-backed TEMP views/triggers on its connection. */
export function isActive() {
  return sourcesActive
}

export function setActive(value: boolean) {
  sourcesActive = value
}

/** Rewrites the SQL and drops parameters that belonged to the removed ON CONFLICT clause. */
export function rewriteQuery(input: string, params: readonly unknown[], active = true) {
  if (!active) return { sql: input, params }
  const result = analyze(input)
  if (!result) return { sql: input, params }
  const sql = result.sql
  if (result.droppedParams === 0) return { sql, params }
  const kept = [
    ...params.slice(0, result.prefixParams),
    ...params.slice(result.prefixParams + result.droppedParams),
  ]
  return { sql, params: kept }
}
