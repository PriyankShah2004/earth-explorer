/**
 * Brings the D1 database up to date before its first use in each Worker instance, by running the
 * SQL files in migrations/ that haven't run yet. Doing it here, rather than with
 * `wrangler d1 migrations apply`, means a deploy needs no extra step: Cloudflare creates the
 * database, and the first request creates its tables.
 */
export type Migration = [name: string, sql: string]

const prepared = new WeakMap<D1Database, Promise<void>>()

/** The database, once every migration has run. */
export async function migrated(db: D1Database, migrations: Migration[]): Promise<D1Database> {
  let ready = prepared.get(db)
  if (!ready) {
    ready = migrate(db, migrations)
    prepared.set(db, ready)
    ready.catch(() => prepared.delete(db))
  }
  await ready
  return db
}

async function migrate(db: D1Database, migrations: Migration[]): Promise<void> {
  await db
    .prepare('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
    .run()
  const { results } = await db.prepare('SELECT name FROM schema_migrations').all<{ name: string }>()
  const done = new Set(results.map((row) => row.name))
  for (const [name, sql] of migrations) {
    if (done.has(name)) continue
    // One batch is one transaction: a migration and its record land together or not at all.
    await db.batch([
      ...statements(sql).map((statement) => db.prepare(statement)),
      db.prepare('INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)').bind(name, new Date().toISOString()),
    ])
  }
}

/** The statements in a migration file, without comments. Migrations must not put ";" inside text. */
export function statements(sql: string): string[] {
  return sql
    .replace(/--.*$/gm, '')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
}
