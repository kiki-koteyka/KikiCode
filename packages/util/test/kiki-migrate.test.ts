import { afterEach, describe, expect, test } from "bun:test"
import { Database, type SQLQueryBindings } from "bun:sqlite"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { KikiMigrate } from "../src/kiki-migrate.js"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    // Windows can hold a just-closed SQLite file for a moment; retry and never fail the test on temp cleanup.
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // A leftover temp directory is harmless; the assertions above already ran.
    }
  }
})

function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiki-migrate-"))
  dirs.push(dir)
  return dir
}

function write(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, "utf8")
}

function fixture() {
  const root = tempRoot()
  const source = { config: path.join(root, "src", "config"), state: path.join(root, "src", "state") }
  const target = { config: path.join(root, "dst", "config"), state: path.join(root, "dst", "state") }
  write(path.join(source.config, "opencode.json"), '{"model":"a/b"}')
  write(path.join(source.config, "cli.json"), "{}")
  write(path.join(source.config, "service.json"), '{"secret":"do-not-copy"}')
  write(path.join(source.config, "AGENTS.md"), "# instructions")
  write(path.join(source.config, "AGENTS", "helper.md"), "---\ndescription: helper\n---\nprompt")
  write(path.join(source.config, "skills", "demo", "SKILL.md"), "# skill")
  write(path.join(source.state, "model.json"), '{"recent":[]}')
  write(path.join(source.state, "latest", "tui", "tabs.json"), "{}")
  write(path.join(source.state, "latest", "locks", "x"), "lock")
  write(path.join(source.state, "prompt-history.jsonl"), '{"prompt":"hi"}\n')
  write(path.join(source.state, "service.json"), "{}")
  return { root, locations: { source, target } }
}

const insert = (db: Database, sql: string, ...params: SQLQueryBindings[]) => db.run(sql, params)

describe("kiki migrate", () => {
  test("plan scans categories read-only and excludes service state", () => {
    const { locations } = fixture()
    const plan = KikiMigrate.plan(locations)
    const byId = Object.fromEntries(plan.categories.map((category) => [category.id, category]))
    expect(plan.source).toEqual(locations.source)
    expect(plan.target).toEqual(locations.target)
    expect(byId.settings).toMatchObject({ available: true, files: 2 })
    expect(byId.agents).toMatchObject({ available: true, files: 2 })
    expect(byId.extensions).toMatchObject({ available: true, files: 1 })
    expect(byId.models).toMatchObject({ available: true, files: 2 })
    expect(byId.prompts).toMatchObject({ available: true, files: 1 })
    expect(byId.settings!.bytes).toBeGreaterThan(0)
    expect(fs.existsSync(locations.target.config)).toBe(false)
    expect(fs.existsSync(locations.target.state)).toBe(false)
  })

  test("missing source roots report every category unavailable", () => {
    const root = tempRoot()
    const plan = KikiMigrate.plan({
      source: { config: path.join(root, "none-config"), state: path.join(root, "none-state") },
      target: { config: path.join(root, "dst-config"), state: path.join(root, "dst-state") },
    })
    expect(plan.categories.every((category) => !category.available && category.files === 0)).toBe(true)
  })

  test("run copies selected categories only and leaves source and service files alone", () => {
    const { locations } = fixture()
    const result = KikiMigrate.run(["settings", "agents", "models", "prompts"], locations)
    expect(result.copied).toBe(7)
    expect(result.overwritten).toBe(0)
    expect(result.backup).toBeUndefined()
    expect(fs.readFileSync(path.join(locations.target.config, "opencode.json"), "utf8")).toBe('{"model":"a/b"}')
    expect(fs.readFileSync(path.join(locations.target.config, "agents", "helper.md"), "utf8")).toContain("description: helper")
    expect(fs.readFileSync(path.join(locations.target.config, "AGENTS.md"), "utf8")).toBe("# instructions")
    expect(fs.readFileSync(path.join(locations.target.state, "latest", "tui", "tabs.json"), "utf8")).toBe("{}")
    expect(fs.readFileSync(path.join(locations.target.state, "prompt-history.jsonl"), "utf8")).toBe('{"prompt":"hi"}\n')
    // Not selected / never copied.
    expect(fs.existsSync(path.join(locations.target.config, "skills"))).toBe(false)
    expect(fs.existsSync(path.join(locations.target.state, "latest", "locks"))).toBe(false)
    expect(fs.existsSync(path.join(locations.target.config, "service.json"))).toBe(false)
    expect(fs.existsSync(path.join(locations.target.state, "service.json"))).toBe(false)
    // Source untouched.
    expect(fs.readFileSync(path.join(locations.source.config, "service.json"), "utf8")).toBe('{"secret":"do-not-copy"}')
    expect(fs.existsSync(path.join(locations.source.state, "model.json"))).toBe(true)
  })

  test("existing target files are backed up before replacement", () => {
    const { locations } = fixture()
    write(path.join(locations.target.config, "opencode.json"), "old-target")
    write(path.join(locations.target.state, "model.json"), "old-model")
    const result = KikiMigrate.run(["settings", "models"], locations)
    expect(result.overwritten).toBe(2)
    expect(typeof result.backup).toBe("string")
    expect(fs.readFileSync(path.join(locations.target.config, "opencode.json"), "utf8")).toBe('{"model":"a/b"}')
    expect(fs.readFileSync(path.join(result.backup!, "config", "opencode.json"), "utf8")).toBe("old-target")
    expect(fs.readFileSync(path.join(result.backup!, "state", "model.json"), "utf8")).toBe("old-model")
  })

  test("run rejects empty and unknown categories", () => {
    const { locations } = fixture()
    expect(() => KikiMigrate.run([], locations)).toThrow("select at least one category")
    expect(() => KikiMigrate.run(["settings", "bogus"], locations)).toThrow("unknown migrate category: bogus")
    expect(fs.existsSync(locations.target.config)).toBe(false)
  })

  test("imports provider credentials and sessions from the OpenCode database", () => {
    const root = tempRoot()
    const source = {
      config: path.join(root, "src", "config"),
      state: path.join(root, "src", "state"),
      data: path.join(root, "src", "data"),
    }
    const target = {
      config: path.join(root, "dst", "config"),
      state: path.join(root, "dst", "state"),
      data: path.join(root, "dst", "data"),
    }
    fs.mkdirSync(source.data, { recursive: true })
    fs.mkdirSync(target.data, { recursive: true })
    const schema = `
      CREATE TABLE account (id text primary key, access_token text not null);
      CREATE TABLE control_account (email text not null, url text not null, access_token text, primary key (email, url));
      CREATE TABLE account_state (id integer primary key, active_account_id text);
      CREATE TABLE credential (id text primary key, label text not null, value text not null);
      CREATE TABLE project (id text primary key, worktree text not null);
      CREATE TABLE project_directory (project_id text not null, directory text not null, primary key (project_id, directory));
      CREATE TABLE workspace (id text primary key, provider text not null);
      CREATE TABLE worktree (project_id text not null, directory text not null, primary key (project_id, directory));
      CREATE TABLE permission (id text primary key, project_id text not null);
      CREATE TABLE blob (hash text primary key, data blob not null);
      CREATE TABLE instruction_blob (hash text primary key, value text);
      CREATE TABLE session_v2 (id text primary key, project_id text not null, title text, time_updated integer);
      CREATE TABLE session_message (id text primary key, session_id text not null, type text not null, seq integer not null, data text not null);
      CREATE TABLE session_part (message_id text not null, session_id text not null, ordinal integer not null, data text not null, primary key (message_id, ordinal));
      CREATE TABLE blob_ref (session_id text not null, message_id text not null, hash text not null, primary key (session_id, message_id, hash));
      CREATE TABLE instruction_entry (session_id text not null, key text not null, value text, primary key (session_id, key));
      CREATE TABLE instruction_state (session_id text primary key, epoch_start integer not null, through_seq integer not null, initial_values text not null, current_values text not null);
    `
    const src = new Database(path.join(source.data, "opencode.db"))
    const dst = new Database(path.join(target.data, "opencode.db"))
    src.exec(schema)
    dst.exec(schema)
    insert(src, "INSERT INTO account VALUES (?, ?)", "acc1", "token")
    insert(src, "INSERT INTO credential VALUES (?, ?, ?)", "cred1", "Personal", "secret")
    insert(src, "INSERT INTO project VALUES (?, ?)", "p1", "C:/repo")
    insert(src, "INSERT INTO session_v2 VALUES (?, ?, ?, ?)", "s1", "p1", "Hello session", 100)
    insert(src, "INSERT INTO session_message VALUES (?, ?, ?, ?, ?)", "m1", "s1", "user", 1, '{"text":"hi"}')
    insert(src, "INSERT INTO session_part VALUES (?, ?, ?, ?)", "m1", "s1", 1, '{"type":"text"}')
    insert(src, "INSERT INTO instruction_state VALUES (?, ?, ?, ?, ?)", "s1", 0, 1, "{}", "{}")
    insert(dst, "INSERT INTO project VALUES (?, ?)", "keep", "C:/kiki")
    insert(dst, "INSERT INTO session_v2 VALUES (?, ?, ?, ?)", "keep-session", "keep", "Keep me", 50)
    src.close()
    dst.close()

    const locations = { source, target }
    const plan = KikiMigrate.plan(locations)
    const byId = Object.fromEntries(plan.categories.map((category) => [category.id, category]))
    expect(byId.credentials).toMatchObject({ available: true, files: 2 })
    expect(byId.sessions).toMatchObject({ available: true, files: 5 })
    expect(byId.credentials!.bytes).toBeGreaterThan(0)
    expect(byId.sessions!.bytes).toBeGreaterThan(0)

    const result = KikiMigrate.run(["credentials", "sessions"], locations)
    expect(result.copied).toBe(7)
    expect(result.overwritten).toBe(0)
    expect(result.backup).toBeString()
    expect(fs.existsSync(path.join(result.backup!, "data", "opencode.db"))).toBe(true)
    expect(result.categories.map((category) => category.id)).toEqual(["credentials", "sessions"])

    const check = new Database(path.join(target.data, "opencode.db"), { readonly: true })
    expect(check.query("SELECT count(*) AS n FROM credential").get()).toEqual({ n: 1 })
    expect(check.query("SELECT count(*) AS n FROM account").get()).toEqual({ n: 1 })
    expect(check.query("SELECT count(*) AS n FROM session_v2").get()).toEqual({ n: 2 })
    expect(check.query("SELECT title FROM session_v2 WHERE id = 's1'").get()).toEqual({ title: "Hello session" })
    expect(check.query("SELECT data FROM session_part WHERE message_id = 'm1'").get()).toEqual({ data: '{"type":"text"}' })
    expect(check.query("SELECT value FROM credential WHERE id = 'cred1'").get()).toEqual({ value: "secret" })
    check.close()

    const verifySource = new Database(path.join(source.data, "opencode.db"), { readonly: true })
    expect(verifySource.query("SELECT count(*) AS n FROM session_v2").get()).toEqual({ n: 1 })
    verifySource.close()

    // A second run merges new and changed rows without touching KikiCode-only data.
    const patch = new Database(path.join(source.data, "opencode.db"))
    insert(patch, "UPDATE credential SET value = ? WHERE id = 'cred1'", "rotated")
    insert(patch, "INSERT INTO session_message VALUES (?, ?, ?, ?, ?)", "m2", "s1", "assistant", 2, '{"text":"hello"}')
    patch.close()
    const again = KikiMigrate.run(["credentials", "sessions"], locations)
    expect(again.overwritten).toBe(7)
    const after = new Database(path.join(target.data, "opencode.db"), { readonly: true })
    expect(after.query("SELECT value FROM credential WHERE id = 'cred1'").get()).toEqual({ value: "rotated" })
    expect(after.query("SELECT count(*) AS n FROM session_message").get()).toEqual({ n: 2 })
    expect(after.query("SELECT title FROM session_v2 WHERE id = 'keep-session'").get()).toEqual({ title: "Keep me" })
    after.close()
  })

  test("database categories stay unavailable when the data roots are missing", () => {
    const root = tempRoot()
    const plan = KikiMigrate.plan({
      source: { config: path.join(root, "none-config"), state: path.join(root, "none-state") },
      target: { config: path.join(root, "dst-config"), state: path.join(root, "dst-state") },
    })
    expect(plan.categories.find((category) => category.id === "credentials")).toMatchObject({ available: false, files: 0 })
    expect(plan.categories.find((category) => category.id === "sessions")).toMatchObject({ available: false, files: 0 })
  })

  test("item selection copies only chosen files and rejects empty or unknown selections", () => {
    const { locations } = fixture()
    const plan = KikiMigrate.plan(locations)
    const settings = plan.categories.find((category) => category.id === "settings")!
    const agents = plan.categories.find((category) => category.id === "agents")!
    expect(settings.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "config:opencode.json", label: "opencode.json", detail: "config" }),
        expect.objectContaining({ id: "config:cli.json", label: "cli.json" }),
      ]),
    )
    expect(agents.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "config:AGENTS.md" }),
        expect.objectContaining({ id: "config:agents/helper.md" }),
      ]),
    )

    const result = KikiMigrate.run(["settings", "agents"], locations, {
      settings: ["config:opencode.json"],
      agents: ["config:agents/helper.md"],
    })
    expect(result.copied).toBe(2)
    expect(fs.readFileSync(path.join(locations.target.config, "opencode.json"), "utf8")).toBe('{"model":"a/b"}')
    expect(fs.existsSync(path.join(locations.target.config, "cli.json"))).toBe(false)
    expect(fs.existsSync(path.join(locations.target.config, "AGENTS.md"))).toBe(false)
    expect(fs.readFileSync(path.join(locations.target.config, "agents", "helper.md"), "utf8")).toContain("description: helper")

    expect(() => KikiMigrate.run(["settings"], locations, { settings: [] })).toThrow("select at least one item for settings")
    expect(() => KikiMigrate.run(["settings"], locations, { settings: ["config:nope"] })).toThrow(
      "unknown migrate item for settings: config:nope",
    )
  })

  test("item selection copies only chosen sessions with their closure and chosen credentials", () => {
    const root = tempRoot()
    const source = {
      config: path.join(root, "src", "config"),
      state: path.join(root, "src", "state"),
      data: path.join(root, "src", "data"),
    }
    const target = {
      config: path.join(root, "dst", "config"),
      state: path.join(root, "dst", "state"),
      data: path.join(root, "dst", "data"),
    }
    fs.mkdirSync(source.data, { recursive: true })
    fs.mkdirSync(target.data, { recursive: true })
    const schema = `
      CREATE TABLE project (id text primary key, worktree text not null);
      CREATE TABLE worktree (project_id text not null, directory text not null, primary key (project_id, directory));
      CREATE TABLE session_v2 (id text primary key, project_id text not null, title text, time_updated integer);
      CREATE TABLE session_message (id text primary key, session_id text not null, type text not null, seq integer not null, data text not null);
      CREATE TABLE session_part (message_id text not null, session_id text not null, ordinal integer not null, data text not null, primary key (message_id, ordinal));
      CREATE TABLE instruction_state (session_id text primary key, epoch_start integer not null, through_seq integer not null, initial_values text not null, current_values text not null);
      CREATE TABLE credential (id text primary key, integration_id text, label text not null, value text not null, active integer);
    `
    const src = new Database(path.join(source.data, "opencode.db"))
    const dst = new Database(path.join(target.data, "opencode.db"))
    src.exec(schema)
    dst.exec(schema)
    insert(src, "INSERT INTO project VALUES (?, ?)", "p1", "C:/one")
    insert(src, "INSERT INTO project VALUES (?, ?)", "p2", "C:/two")
    insert(src, "INSERT INTO worktree VALUES (?, ?)", "p1", "C:/one-wt")
    insert(src, "INSERT INTO worktree VALUES (?, ?)", "p2", "C:/two-wt")
    insert(src, "INSERT INTO session_v2 VALUES (?, ?, ?, ?)", "s1", "p1", "First session", 200)
    insert(src, "INSERT INTO session_v2 VALUES (?, ?, ?, ?)", "s2", "p2", "Second session", 100)
    insert(src, "INSERT INTO session_message VALUES (?, ?, ?, ?, ?)", "m1", "s1", "user", 1, '{"text":"one"}')
    insert(src, "INSERT INTO session_message VALUES (?, ?, ?, ?, ?)", "m2", "s2", "user", 1, '{"text":"two"}')
    insert(src, "INSERT INTO session_part VALUES (?, ?, ?, ?)", "m1", "s1", 1, '{"type":"text"}')
    insert(src, "INSERT INTO session_part VALUES (?, ?, ?, ?)", "m2", "s2", 1, '{"type":"text"}')
    insert(src, "INSERT INTO instruction_state VALUES (?, ?, ?, ?, ?)", "s1", 0, 1, "{}", "{}")
    insert(src, "INSERT INTO instruction_state VALUES (?, ?, ?, ?, ?)", "s2", 0, 1, "{}", "{}")
    insert(src, "INSERT INTO credential VALUES (?, ?, ?, ?, ?)", "cred1", "opencode", "Personal", "one", 1)
    insert(src, "INSERT INTO credential VALUES (?, ?, ?, ?, ?)", "cred2", "opencode", "Work", "two", 0)
    src.close()
    dst.close()

    const locations = { source, target }
    const plan = KikiMigrate.plan(locations)
    const sessions = plan.categories.find((category) => category.id === "sessions")!
    const credentials = plan.categories.find((category) => category.id === "credentials")!
    expect(sessions.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "s1", label: "First session" }),
        expect.objectContaining({ id: "s2", label: "Second session" }),
      ]),
    )
    const cred1 = credentials.items!.find((item) => item.label === "Personal")!
    expect(credentials.items).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Work" })]))

    const result = KikiMigrate.run(["sessions", "credentials"], locations, {
      sessions: ["s1"],
      credentials: [cred1.id],
    })
    expect(result.copied).toBeGreaterThan(0)
    expect(fs.existsSync(path.join(result.backup!, "data", "opencode.db"))).toBe(true)

    const check = new Database(path.join(target.data, "opencode.db"), { readonly: true })
    expect(check.query("SELECT id FROM session_v2 ORDER BY id").all()).toEqual([{ id: "s1" }])
    expect(check.query("SELECT id FROM project ORDER BY id").all()).toEqual([{ id: "p1" }])
    expect(check.query("SELECT project_id FROM worktree ORDER BY project_id").all()).toEqual([{ project_id: "p1" }])
    expect(check.query("SELECT id FROM session_message ORDER BY id").all()).toEqual([{ id: "m1" }])
    expect(check.query("SELECT message_id FROM session_part ORDER BY message_id").all()).toEqual([{ message_id: "m1" }])
    expect(check.query("SELECT session_id FROM instruction_state ORDER BY session_id").all()).toEqual([{ session_id: "s1" }])
    expect(check.query("SELECT id FROM credential ORDER BY id").all()).toEqual([{ id: "cred1" }])
    check.close()
  })
})
