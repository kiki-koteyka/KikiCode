export * as Database from "./database.js"

import { EffectDrizzleSqlite } from "./drizzle.js"
import { sqliteLayer } from "#sqlite"
import { Context, Effect, Layer, Schema, Semaphore } from "effect"
import type { SqlClient } from "effect/sql"
import { Global } from "@opencode/util/global"
import { closeSync, existsSync, openSync } from "node:fs"
import { chmod } from "node:fs/promises"
import { isAbsolute, join } from "path"
import { DatabaseMigration } from "./migration.js"
import { KikiSources } from "./kiki-sources.js"
import { makeGlobalNode } from "@opencode/util/effect/app-node"

const makeDatabase = EffectDrizzleSqlite.makeWithDefaults()
type DatabaseShape = Effect.Success<typeof makeDatabase>

export interface Interface {
  db: DatabaseShape
}

export const Options = Schema.Struct({
  path: Schema.optional(Schema.String),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@opencode/storage/Database") {}

// The bootstrap lock is scoped to the database being built, never to this
// module: on workerd every Durable Object in an isolate shares module state, and
// releasing a shared semaphore resumes the waiting object's fiber inside the
// releasing object's I/O context, where its first storage call is rejected as
// cross-object I/O.
// Only a database file the user opens imports their legacy auth.json; in-memory and injected databases belong to
// embedders and tests, which must not pick up the user's credentials.
type SourceClient = {
  run(query: string): Effect.Effect<unknown, unknown>
  all<T>(query: string): Effect.Effect<T[], unknown>
  transaction<A>(work: (tx: SourceClient) => Effect.Effect<A, unknown>): Effect.Effect<A, unknown>
}

// Exposes an existing OpenCode database as a second session source on the KikiCode connection.
// Failures only disable the merge; the main database keeps working on its own.
const installSources = (db: unknown, source: { filename: string; dataDir: string }) =>
  Effect.gen(function* () {
    KikiSources.setActive(false)
    if (process.env.KIKICODE_SOURCES === "0") return
    if (!KikiSources.isKikiMainDatabase(source.filename, source.dataDir)) return
    const opencode = KikiSources.opencodeDatabasePath()
    if (!existsSync(opencode)) return
    const client = db as SourceClient
    const attached = yield* client
      .run(KikiSources.attachStatement(opencode))
      .pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)))
    if (!attached) return
    const detach = client.run("DETACH DATABASE oc").pipe(Effect.ignore)
    const tables = yield* client
      .all<{ name: string }>("SELECT name FROM oc.sqlite_master WHERE type = 'table'")
      .pipe(
        Effect.map((rows) => new Set(rows.map((row) => row.name))),
        Effect.catch(() => Effect.succeed(new Set<string>())),
      )
    if (KikiSources.requiredTables().some((name) => !tables.has(name))) {
      yield* detach
      return
    }
    // Older OpenCode databases may lack columns added in newer schemas (e.g. session_inbox.wake_on_restart).
    // Read the attached schema so the shadow views/triggers only touch columns the oc file actually has.
    const ocColumns: Record<string, Set<string>> = {}
    for (const def of KikiSources.tableDefinitions()) {
      const rows = yield* client.all<{ name: string }>(`PRAGMA oc.table_info(${def.name})`).pipe(
        Effect.catch(() => Effect.succeed([] as { name: string }[])),
      )
      ocColumns[def.name] = new Set(rows.map((row) => row.name))
    }
    const installed = yield* client
      .transaction((tx) =>
        Effect.forEach(KikiSources.installStatements(undefined, ocColumns), (statement) => tx.run(statement), { discard: true }),
      )
      .pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)))
    if (!installed) {
      yield* detach
      return
    }
    KikiSources.setActive(true)
  })

const databaseLayer = (
  lock: Effect.Effect<Semaphore.Semaphore>,
  legacyCredentials = false,
  source?: { filename: string; dataDir: string },
) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const db = yield* makeDatabase
      // Durable Object SQLite rejects tuning pragmas and `PRAGMA foreign_keys` (which it enforces by default).
      if (!EffectDrizzleSqlite.managesTransactionsNatively(db.$client)) {
        yield* db.run("PRAGMA journal_mode = WAL")
        yield* db.run("PRAGMA synchronous = NORMAL")
        yield* db.run("PRAGMA busy_timeout = 5000")
        yield* db.run("PRAGMA cache_size = -64000")
        yield* db.run("PRAGMA foreign_keys = ON")
      }
      const semaphore = yield* lock
      yield* semaphore.withPermit(DatabaseMigration.apply(db, { legacyCredentials }))
      if (source) yield* installSources(db, source)
      else KikiSources.setActive(false)

      return { db }
    }).pipe(Effect.orDie),
  )

// Two instances over one file bootstrap the same schema, so file databases
// share a lock per path. Each in-memory database is its own connection.
const locks = new Map<string, Semaphore.Semaphore>()

function lockFor(filename: string) {
  const existing = locks.get(filename)
  if (existing) return existing
  const lock = Semaphore.makeUnsafe(1)
  locks.set(filename, lock)
  return lock
}

export function layer(options: Options = { path: ":memory:" }) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const provide = (filename: string, source?: { filename: string; dataDir: string }) =>
        (filename === ":memory:"
          ? databaseLayer(Semaphore.make(1))
          : databaseLayer(Effect.succeed(lockFor(filename)), true, source)
        ).pipe(Layer.provide(sqliteLayer({ filename })))
      const filename = options.path ?? ":memory:"
      if (filename === ":memory:") return provide(filename)
      const global = yield* Global.Service
      const file = isAbsolute(filename) ? filename : join(global.data, filename)
      yield* Effect.promise(() => restrictToOwner(file))
      return provide(file, { filename: file, dataDir: global.data })
    }),
  )
}

// SQLite creates new sidecars with the database's mode, but does not tighten existing sidecars.
// Windows relies on the user profile directory's inherited ACLs instead of POSIX modes.
async function restrictToOwner(filename: string) {
  if (process.platform === "win32") return
  // Opening and closing an existing database can release another connection's POSIX locks.
  // Create missing files synchronously so another fiber cannot open one before it is restricted.
  if (!existsSync(filename)) closeSync(openSync(filename, "a", 0o600))
  await chmod(filename, 0o600)
  await Promise.all(
    [`${filename}-wal`, `${filename}-shm`].map((file) =>
      chmod(file, 0o600).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error
      }),
    ),
  )
}

// The database service over an injected SqlClient, for runtimes that receive
// database storage instead of opening a filesystem path. Any client provided
// here still goes through the pragma guards and migrations; Global is required
// because migrations may read it (the v1 import). The lock is created per build
// because every Durable Object builds this layer over its own storage.
export const layerFromClient: Layer.Layer<Service, never, SqlClient.SqlClient | Global.Service> = databaseLayer(
  Semaphore.make(1),
)

export function configured(options?: Options) {
  return makeGlobalNode({ service: Service, layer: layer(options), deps: [Global.node] })
}

/** `configured`, but over an injected SqlClient layer instead of a filesystem path. */
export function configuredClient(client: Layer.Layer<SqlClient.SqlClient>) {
  return makeGlobalNode({
    service: Service,
    layer: layerFromClient.pipe(Layer.provide(client)),
    deps: [Global.node],
  })
}

export const node = configured({ path: ":memory:" })
