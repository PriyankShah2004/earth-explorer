// Saved places against a real SQLite database (Node's built-in one stands in for D1), with the
// real migration file, so the schema and the queries are both tested.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, test } from 'node:test'
import { migrated } from '../worker/database.ts'
import { deleteUserData, listSaved, MAX_SAVED, parsePlace, savePlace, unsavePlace } from '../worker/saved.ts'

const MIGRATIONS = [['0001_saved_places', readFileSync('migrations/0001_saved_places.sql', 'utf8')]]

/** The parts of D1's API the Worker uses, on top of node:sqlite. */
function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
    runSync: () => sqlite.prepare(sql).run(...values),
  })
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map((s) => s.runSync())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  }
}

let db
beforeEach(async () => {
  db = await migrated(fakeD1(), MIGRATIONS)
})

const yosemite = { kind: 'attraction', name: 'Yosemite National Park', longitude: -119.5383, latitude: 37.8651 }
const put = (user, id, body = yosemite) =>
  savePlace(new Request('https://x/', { method: 'PUT', body: JSON.stringify(body) }), db, user, id)
const list = async (user) => (await (await listSaved(db, user)).json()).places

test('saves, lists and removes a place', async () => {
  assert.equal((await put('alice', 'Q180402')).status, 200)
  const [saved] = await list('alice')
  assert.deepEqual({ ...saved, savedAt: undefined }, { placeId: 'Q180402', ...yosemite, savedAt: undefined })
  assert.match(saved.savedAt, /^\d{4}-\d\d-\d\dT/)
  await unsavePlace(db, 'alice', 'Q180402')
  assert.deepEqual(await list('alice'), [])
})

test('saving twice keeps one row', async () => {
  await put('alice', 'Q180402')
  await put('alice', 'Q180402', { ...yosemite, name: 'Yosemite' })
  const places = await list('alice')
  assert.equal(places.length, 1)
  assert.equal(places[0].name, 'Yosemite')
})

test("one person never sees or changes another's places", async () => {
  await put('alice', 'Q180402')
  assert.deepEqual(await list('bob'), [])
  await unsavePlace(db, 'bob', 'Q180402')
  await deleteUserData(db, 'bob')
  assert.equal((await list('alice')).length, 1)
})

test('deleting an account removes all of its places', async () => {
  await put('alice', 'Q180402')
  await put('alice', 'Q30', { kind: 'country', name: 'United States', longitude: -98.6, latitude: 39.6 })
  await put('bob', 'Q30', { kind: 'country', name: 'United States', longitude: -98.6, latitude: 39.6 })
  assert.deepEqual(await (await deleteUserData(db, 'alice')).json(), { removed: 2 })
  assert.deepEqual(await list('alice'), [])
  assert.equal((await list('bob')).length, 1)
})

test('refuses bad requests', async () => {
  assert.equal((await put('alice', 'Q1; DROP TABLE saved_places')).status, 400)
  assert.equal((await put('alice', 'Q1', { ...yosemite, kind: 'planet' })).status, 400)
  assert.equal((await put('alice', 'Q1', { ...yosemite, latitude: 91 })).status, 400)
  assert.equal((await put('alice', 'Q1', { ...yosemite, name: 'x'.repeat(201) })).status, 400)
  assert.equal((await put('alice', 'Q1', { ...yosemite, name: 'x'.repeat(2_000) })).status, 413)
  const notJson = new Request('https://x/', { method: 'PUT', body: 'not json' })
  assert.equal((await savePlace(notJson, db, 'alice', 'Q1')).status, 400)
  assert.equal(parsePlace('Q1', { ...yosemite, longitude: '12' }), undefined)
})

test(`stops at ${MAX_SAVED} places, but re-saving one still works`, async () => {
  for (let i = 1; i <= MAX_SAVED; i++) await put('alice', `Q${i}`)
  assert.equal((await put('alice', `Q${MAX_SAVED + 1}`)).status, 409)
  assert.equal((await put('alice', 'Q1')).status, 200)
})

test('migrations run once and are safe to run again', async () => {
  const fresh = fakeD1()
  await migrated(fresh, MIGRATIONS)
  // A second Worker instance on the same database.
  const again = { ...fresh }
  await migrated(again, MIGRATIONS)
  const { results } = await fresh.prepare('SELECT name FROM schema_migrations').all()
  assert.deepEqual(results.map((r) => r.name), ['0001_saved_places'])
})
