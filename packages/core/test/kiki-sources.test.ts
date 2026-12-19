import { Database } from "bun:sqlite"
import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { KikiSources } from "../src/database/kiki-sources.js"

const defs = KikiSources.tableDefinitions()

function setup(names: readonly string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-sources-"))
  const mainPath = path.join(dir, "main.db")
  const ocPath = path.join(dir, "oc.db")
  const selected = defs.filter((def) => names.includes(def.name))
  for (const filename of [mainPath, ocPath]) {
    const db = new Database(filename)
    for (const def of selected) {
      db.run(
        `CREATE TABLE "${def.name}" (${def.columns.map((column) => `"${column}"`).join(", ")}, PRIMARY KEY (${def.pk
          .map((column) => `"${column}"`)
          .join(", ")}))`,
      )
    }
    db.close()
  }
  const db = new Database(mainPath)
  db.run("PRAGMA foreign_keys = ON")
  db.run(KikiSources.attachStatement(ocPath))
  for (const statement of KikiSources.installStatements(names)) db.run(statement)
  return {
    db,
    cleanup() {
      db.close()
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

function find(name: string) {
  const def = defs.find((item) => item.name === name)
  if (!def) throw new Error(`missing table ${name}`)
  return def
}

// Emulates Drizzle: every column is named, omitted values bind as null, and conflict/returning
// suffixes match the generated SQL shape.
function statement(name: string, values: Record<string, string | number | null>, suffix = "") {
  const def = find(name)
  return {
    columns: def.columns,
    sql: `insert into "${name}" (${def.columns.map((column) => `"${column}"`).join(", ")}) values (${def.columns
      .map(() => "?")
      .join(", ")})${suffix}`,
    params: def.columns.map((column) => values[column] ?? null),
  }
}

function insert(db: Database, name: string, values: Record<string, string | number | null>, suffix = "") {
  const query = statement(name, values, suffix)
  return db.query(KikiSources.rewriteSQL(query.sql)).all(...query.params) as unknown[]
}

function count(db: Database, target: "main" | "oc", table: string) {
  return (db.query(`SELECT count(*) AS n FROM ${target}."${table}"`).get() as { n: number }).n
}

function session(id: string, extra: Record<string, string | number | null> = {}) {
  return {
    id,
    project_id: "proj",
    slug: id,
    directory: "C:/work",
    version: "test",
    ...extra,
  }
}

describe("KikiSources", () => {
  test("routes session-scoped rows to the database that owns the session", () => {
    const env = setup(["session_v2", "session_message", "session_part"])
    try {
      const { db } = env
      db.run(`INSERT INTO oc.session_v2 ("id", "project_id", "slug", "directory", "version") VALUES ('ses_oc', 'p', 's', 'C:/work', '2.5.1')`)

      const inserted = insert(db, "session_v2", session("ses_kc"), ` returning "id"`)
      expect(inserted).toEqual([{ id: "ses_kc" }])
      expect(count(db, "main", "session_v2")).toBe(1)
      expect(db.query(`SELECT "id" FROM oc.session_v2`).all()).toEqual([{ id: "ses_oc" }])

      const sessionRow = db.query(`SELECT * FROM "session_v2" WHERE "id" = 'ses_kc'`).get() as Record<string, unknown>
      expect(sessionRow.cost).toBe(0)
      expect(sessionRow.resume_attempts).toBe(0)
      expect(sessionRow.time_created).toBeGreaterThan(0)

      insert(db, "session_message", {
        id: "msg_oc",
        session_id: "ses_oc",
        type: "user",
        seq: 1,
        data: "{}",
      })
      insert(db, "session_message", {
        id: "msg_kc",
        session_id: "ses_kc",
        type: "user",
        seq: 1,
        data: "{}",
      })
      expect(count(db, "oc", "session_message")).toBe(1)
      expect(count(db, "main", "session_message")).toBe(1)
      expect(db.query(`SELECT "id" FROM "session_message" ORDER BY "id"`).all()).toEqual([
        { id: "msg_kc" },
        { id: "msg_oc" },
      ])

      db.run(`UPDATE "session_message" SET "data" = '{"v":2}' WHERE "id" = 'msg_oc'`)
      expect(count(db, "main", "session_message")).toBe(1)
      expect((db.query(`SELECT "data" FROM oc.session_message WHERE "id" = 'msg_oc'`).get() as { data: string }).data).toBe(
        '{"v":2}',
      )

      db.run(`UPDATE "session_v2" SET "title" = 'Renamed' WHERE "id" = 'ses_oc'`)
      expect((db.query(`SELECT "title" FROM oc.session_v2 WHERE "id" = 'ses_oc'`).get() as { title: string }).title).toBe(
        "Renamed",
      )
      expect(count(db, "main", "session_v2")).toBe(1)

      insert(db, "session_part", {
        message_id: "msg_oc",
        session_id: "ses_oc",
        ordinal: 0,
        type: "text",
        data: "{}",
      })
      db.run(`DELETE FROM "session_part" WHERE "message_id" = 'msg_oc'`)
      expect(count(db, "oc", "session_part")).toBe(0)
      expect(count(db, "main", "session_v2")).toBe(1)

      db.run(`DELETE FROM "session_v2" WHERE "id" = 'ses_kc'`)
      expect(count(db, "main", "session_v2")).toBe(0)
      expect(count(db, "oc", "session_v2")).toBe(1)
    } finally {
      env.cleanup()
    }
  })

  test("rewrites ON CONFLICT statements onto sibling views and keeps DO NOTHING idempotent", () => {
    const env = setup(["session_v2", "session_inbox", "instruction_entry", "blob_ref", "blob"])
    try {
      const { db } = env
      db.run(`INSERT INTO oc.session_v2 ("id", "project_id", "slug", "directory", "version") VALUES ('ses_oc', 'p', 's', 'C:/work', '2.5.1')`)

      // Overwriting an OpenCode session id with ON CONFLICT DO NOTHING must not copy it into main.
      insert(db, "session_v2", session("ses_oc", { title: "shadow" }), " on conflict do nothing")
      expect(count(db, "main", "session_v2")).toBe(0)
      expect(count(db, "oc", "session_v2")).toBe(1)

      // A fresh session is inserted and a repeated insert is ignored.
      insert(db, "session_v2", session("ses_kc"), " on conflict do nothing")
      insert(db, "session_v2", session("ses_kc"), " on conflict do nothing")
      expect(count(db, "main", "session_v2")).toBe(1)

      // Inbox DO NOTHING follows the session; duplicate id stays ignored.
      const inbox = { id: "in_1", session_id: "ses_oc", type: "user", payload: "{}", delivery: "steer", enqueued_seq: 1 }
      insert(db, "session_inbox", inbox, " on conflict do nothing returning \"id\"")
      insert(db, "session_inbox", inbox, " on conflict do nothing returning \"id\"")
      expect(count(db, "oc", "session_inbox")).toBe(1)
      expect(count(db, "main", "session_inbox")).toBe(0)

      // Blob leaks into both databases so foreign keys hold on either side; repeated insert is harmless.
      const blob = { hash: "h1", mime: "text/plain", bytes: 2, data: "hi" }
      insert(db, "blob", blob, " on conflict do nothing")
      insert(db, "blob", blob, " on conflict do nothing")
      expect(count(db, "main", "blob")).toBe(1)
      expect(count(db, "oc", "blob")).toBe(1)

      // Instruction entry DO UPDATE rewrites the existing OpenCode row in place.
      const entry = { session_id: "ses_oc", key: "k", value: "a", removed: 0 }
      insert(
        db,
        "instruction_entry",
        entry,
        ` on conflict ("session_id", "key") do update set "value" = excluded."value", "removed" = excluded."removed", "time_updated" = excluded."time_updated"`,
      )
      insert(
        db,
        "instruction_entry",
        { ...entry, value: "b" },
        ` on conflict ("session_id", "key") do update set "value" = excluded."value", "removed" = excluded."removed", "time_updated" = excluded."time_updated"`,
      )
      expect(count(db, "oc", "instruction_entry")).toBe(1)
      expect(count(db, "main", "instruction_entry")).toBe(0)
      expect((db.query(`SELECT "value" FROM oc.instruction_entry`).get() as { value: string }).value).toBe("b")

      // Blob refs upsert seq for the owning session.
      insert(
        db,
        "blob_ref",
        { session_id: "ses_oc", message_id: "m1", hash: "h1", seq: 1 },
        ` on conflict ("session_id", "message_id", "hash") do update set "seq" = excluded."seq"`,
      )
      insert(
        db,
        "blob_ref",
        { session_id: "ses_oc", message_id: "m1", hash: "h1", seq: 2 },
        ` on conflict ("session_id", "message_id", "hash") do update set "seq" = excluded."seq"`,
      )
      expect(count(db, "oc", "blob_ref")).toBe(1)
      expect((db.query(`SELECT "seq" FROM oc.blob_ref`).get() as { seq: number }).seq).toBe(2)
    } finally {
      env.cleanup()
    }
  })

  test("mirrors projects, distinguishes worktree claim/replace, and removes blobs on both sides", () => {
    const env = setup(["project", "project_directory", "worktree", "blob"])
    try {
      const { db } = env
      db.run(
        `INSERT INTO oc.project ("id", "worktree", "vcs", "time_created", "time_updated", "time_active", "sandboxes") VALUES ('p1', 'C:/work', 'git', 1, 1, 1, '[]')`,
      )
      db.run(`INSERT INTO oc.worktree ("project_id", "directory", "strategy", "time_created") VALUES ('p1', 'C:/work', 'git', 1)`)

      const project = { id: "p1", worktree: "C:/work", vcs: "git", sandboxes: "[]" }
      const projectUpsert = ` on conflict ("id") do update set "vcs" = excluded."vcs" where "project"."vcs" is not excluded."vcs"`
      insert(db, "project", project, projectUpsert)
      // New main row mirrors the OpenCode project; the view deduplicates by id.
      expect(count(db, "main", "project")).toBe(1)
      expect((db.query(`SELECT count(*) AS n FROM "project"`).get() as { n: number }).n).toBe(1)
      insert(db, "project", { ...project, vcs: "jj" }, projectUpsert)
      expect((db.query(`SELECT "vcs" FROM main.project`).get() as { vcs: string }).vcs).toBe("jj")

      // Claim upsert (has WHERE) never overwrites another strategy.
      insert(
        db,
        "worktree",
        { project_id: "p1", directory: "C:/work", strategy: "copy" },
        ` on conflict ("project_id", "directory") do update set "strategy" = excluded."strategy" where "worktree"."strategy" is null`,
      )
      expect((db.query(`SELECT "strategy" FROM "worktree"`).get() as { strategy: string }).strategy).toBe("git")

      // Replace upsert (no WHERE) overwrites it.
      insert(
        db,
        "worktree",
        { project_id: "p1", directory: "C:/work", strategy: "copy" },
        ` on conflict ("project_id", "directory") do update set "strategy" = excluded."strategy"`,
      )
      expect((db.query(`SELECT "strategy" FROM oc.worktree`).get() as { strategy: string }).strategy).toBe("copy")

      // DO NOTHING insert into worktree keeps the existing row untouched.
      insert(
        db,
        "worktree",
        { project_id: "p1", directory: "C:/work", strategy: "other" },
        " on conflict do nothing",
      )
      expect((db.query(`SELECT "strategy" FROM oc.worktree`).get() as { strategy: string }).strategy).toBe("copy")

      const blob = { hash: "h", mime: "text/plain", bytes: 1, data: "x" }
      insert(db, "blob", blob, " on conflict do nothing")
      expect(count(db, "main", "blob")).toBe(1)
      expect(count(db, "oc", "blob")).toBe(1)
      db.run(`DELETE FROM "blob" WHERE "hash" = 'h'`)
      expect(count(db, "main", "blob")).toBe(0)
      expect(count(db, "oc", "blob")).toBe(0)
    } finally {
      env.cleanup()
    }
  })

  test("tolerates an older oc database missing newer columns", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-sources-old-"))
    const mainPath = path.join(dir, "main.db")
    const ocPath = path.join(dir, "oc.db")
    const names = ["session_v2", "session_inbox"]
    const selected = defs.filter((def) => names.includes(def.name))
    const create = (filename: string, omit: string[] = []) => {
      const db = new Database(filename)
      for (const def of selected) {
        const columns = def.columns.filter((column) => !omit.includes(column))
        db.run(
          `CREATE TABLE "${def.name}" (${columns.map((column) => `"${column}"`).join(", ")}, PRIMARY KEY (${def.pk
            .map((column) => `"${column}"`)
            .join(", ")}))`,
        )
      }
      db.close()
    }
    create(mainPath)
    create(ocPath, ["wake_on_restart"])
    const db = new Database(mainPath)
    try {
      db.run(KikiSources.attachStatement(ocPath))
      const ocCols = Object.fromEntries(
        selected.map((def) => {
          const info = db.query(`PRAGMA oc.table_info(${def.name})`).all() as { name: string }[]
          return [def.name, new Set(info.map((row) => row.name))]
        }),
      )
      for (const statement of KikiSources.installStatements(names, ocCols)) db.run(statement)
      db.run(`INSERT INTO oc.session_v2 ("id", "project_id", "slug", "directory", "version") VALUES ('ses_oc', 'p', 's', 'C:/work', '2.5.1')`)

      const ocInbox = { id: "in_oc", session_id: "ses_oc", type: "user", payload: "{}", delivery: "steer", wake_on_restart: 1, enqueued_seq: 1 }
      insert(db, "session_inbox", ocInbox, " on conflict do nothing returning \"id\"")
      expect(count(db, "oc", "session_inbox")).toBe(1)
      expect(count(db, "main", "session_inbox")).toBe(0)
      expect((db.query(`SELECT "wake_on_restart" AS w FROM "session_inbox" WHERE "id" = 'in_oc'`).get() as { w: number }).w).toBe(0)

      const mainInbox = { id: "in_kc", session_id: "ses_kc", type: "user", payload: "{}", delivery: "steer", wake_on_restart: 1, enqueued_seq: 1 }
      insert(db, "session_inbox", mainInbox, " on conflict do nothing returning \"id\"")
      expect(count(db, "main", "session_inbox")).toBe(1)
      expect((db.query(`SELECT "wake_on_restart" AS w FROM "session_inbox" WHERE "id" = 'in_kc'`).get() as { w: number }).w).toBe(1)
    } finally {
      db.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("rewriteQuery drops parameters that lived in the conflict clause", () => {
    const input = `insert into "project" ("id", "worktree", "vcs", "time_created", "time_updated") values (?, ?, ?, ?, ?) on conflict ("id") do update set "vcs" = ?, "time_updated" = ? where "project"."vcs" is not ? returning "id"`
    const result = KikiSources.rewriteQuery(input, ["p1", "C:/w", "git", 1, 2, "git", 3, null])
    expect(result.sql).toBe(
      `insert into "__kiki_upsert_project" ("id", "worktree", "vcs", "time_created", "time_updated") values (?, ?, ?, ?, ?) returning "id"`,
    )
    expect(result.params).toEqual(["p1", "C:/w", "git", 1, 2])
    const untouched = KikiSources.rewriteQuery(input, ["p1", "C:/w", "git", 1, 2, "git", 3, null], false)
    expect(untouched.sql).toBe(input)
    expect(untouched.params).toEqual(["p1", "C:/w", "git", 1, 2, "git", 3, null])
    KikiSources.setActive(true)
    expect(KikiSources.isActive()).toBe(true)
    KikiSources.setActive(false)
    expect(KikiSources.isActive()).toBe(false)
    expect(KikiSources.rewriteSQL(`insert into "kv" ("key", "value") values (?, ?) on conflict do nothing`)).toBe(
      `insert into "kv" ("key", "value") values (?, ?) on conflict do nothing`,
    )
  })

  test("rewriteSQL leaves unrelated statements alone and picks the right view", () => {
    const untouched = `insert into "kv" ("key", "value") values (?, ?) on conflict do nothing`
    expect(KikiSources.rewriteSQL(untouched)).toBe(untouched)
    expect(KikiSources.rewriteSQL(`insert into "kv" ("key", "value") values (?, ?)`)).toBe(
      `insert into "kv" ("key", "value") values (?, ?)`,
    )

    const rewritten = KikiSources.rewriteSQL(
      `insert into "session_v2" ("id", "title") values (?, ?) on conflict do nothing returning "id"`,
    )
    expect(rewritten).toBe(`insert into "__kiki_ignore_session_v2" ("id", "title") values (?, ?) returning "id"`)

    const claim = KikiSources.rewriteSQL(
      `insert into "worktree" ("project_id", "directory") values (?, ?) on conflict ("project_id", "directory") do update set "strategy" = excluded."strategy" where "worktree"."strategy" is null`,
    )
    expect(claim.startsWith(`insert into "__kiki_upsert_worktree_claim" `)).toBe(true)

    const replace = KikiSources.rewriteSQL(
      `insert into "worktree" ("project_id", "directory") values (?, ?) on conflict ("project_id", "directory") do update set "strategy" = excluded."strategy"`,
    )
    expect(replace.startsWith(`insert into "__kiki_upsert_worktree" `)).toBe(true)
  })
})
