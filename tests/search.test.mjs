// Place search: which Wikidata matches become results. Wikidata is faked: no network.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { searchPlaces } from '../src/places/search-source.ts'
import { searchResponse } from '../worker/search.ts'

const realFetch = globalThis.fetch
afterEach(() => (globalThis.fetch = realFetch))

const known = { country: new Set(['Q38']), state: new Set(['Q816']), areaCenters: { Q5456: [-72, -20] }, trails: [] }

/** Fakes Wikidata: `matches` in its order, `located` = { id: [lat, lon, articles] }. Records the requests. */
function fakeWikidata(matches, located) {
  const requests = []
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams
    requests.push(params)
    if (params.get('action') === 'wbsearchentities') return Response.json({ search: matches })
    const pages = params
      .get('titles')
      .split('|')
      .map((title) => {
        if (!located[title]) return { title }
        const [lat, lon, articles] = located[title]
        return { title, coordinates: [{ lat, lon, primary: true }], pageprops: articles ? { 'wb-sitelinks': String(articles) } : undefined }
      })
    return Response.json({ query: { pages } })
  }
  return requests
}

test('keeps Wikidata order, drops matches with no location, and tags countries and states', async () => {
  const requests = fakeWikidata(
    [
      { id: 'Q118841', label: 'Grand Canyon', description: 'canyon in Arizona' },
      { id: 'Q135067428', label: 'Grand Canyon', description: '1942 novel' },
      { id: 'Q816', label: 'Arizona', description: 'state of the United States' },
      { id: 'Q38', label: 'Italy' },
    ],
    { Q38: [42.5, 12.5], Q816: [34.3, -111.7], Q118841: [36.1, -112.1] },
  )
  const results = await searchPlaces('grand canyon', known)
  assert.deepEqual(
    results.map(({ id, kind }) => [id, kind]),
    [
      ['Q118841', 'place'],
      ['Q816', 'state'],
      ['Q38', 'country'],
    ],
  )
  assert.deepEqual(results[0], {
    id: 'Q118841',
    name: 'Grand Canyon',
    description: 'canyon in Arizona',
    kind: 'place',
    longitude: -112.1,
    latitude: 36.1,
  })
  assert.equal(requests[1].get('titles'), 'Q118841|Q135067428|Q816|Q38')
  // Both requests work from a browser too.
  assert.ok(requests.every((params) => params.get('origin') === '*'))
})

test('puts exact names first, then names starting with the search, then the best known', async () => {
  fakeWikidata(
    [
      { id: 'Q4570025', label: 'Grand Canyon University', match: { type: 'label' } },
      { id: 'Q816', label: 'Arizona', match: { type: 'alias' } },
      { id: 'Q220289', label: 'Grand Canyon National Park', match: { type: 'label' } },
      { id: 'Q118841', label: 'Grand Canyon', match: { type: 'label' } },
    ],
    { Q4570025: [33.5, -112.1, 10], Q816: [34.3, -111.7, 245], Q220289: [36.1, -112.1, 60], Q118841: [36.1, -112.1, 116] },
  )
  const names = (await searchPlaces('Grand  canyon', known)).map((result) => result.name)
  assert.deepEqual(names, ['Grand Canyon', 'Grand Canyon National Park', 'Grand Canyon University', 'Arizona'])
})

test('finds natural areas Wikidata has no location for', async () => {
  fakeWikidata(
    [
      { id: 'Q10411246', label: 'Andes', description: 'town in Colombia', match: { type: 'label' } },
      { id: 'Q5456', label: 'Andes', description: 'mountain range', match: { type: 'label' } },
    ],
    { Q10411246: [5.6, -75.9, 30] },
  )
  const andes = (await searchPlaces('andes', known)).find((result) => result.id === 'Q5456')
  assert.deepEqual([andes.longitude, andes.latitude, andes.kind], [-72, -20, 'place'])
})

test('finds rivers, which have a source and a mouth but no main location', async () => {
  const points = {
    Q5089: [{ lat: 30.145, lon: 78.5975, primary: false }, { lat: 22, lon: 90.9, primary: false }],
    Q38: [{ lat: 47.1, lon: 12.18, primary: false }, { lat: 42.5, lon: 12.5, primary: true }],
    Q5456: [{ lat: -21.8, lon: -66.7, primary: false }],
  }
  let asked
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams
    if (params.get('action') === 'wbsearchentities')
      return Response.json({ search: Object.keys(points).map((id) => ({ id, label: id })) })
    asked = params.get('coprimary')
    return Response.json({ query: { pages: Object.entries(points).map(([title, coordinates]) => ({ title, coordinates })) } })
  }
  const at = Object.fromEntries((await searchPlaces('x', known)).map((r) => [r.id, [r.longitude, r.latitude]]))
  assert.equal(asked, 'all')
  assert.deepEqual(at, { Q5089: [78.5975, 30.145], Q38: [12.5, 42.5], Q5456: [-72, -20] })
})

test('shows at most 8 results and skips the second request when nothing matches', async () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `Q${i + 1}`, label: `Place ${i + 1}` }))
  fakeWikidata(many, Object.fromEntries(many.map(({ id }) => [id, [1, 2]])))
  assert.equal((await searchPlaces('place', known)).length, 8)

  const requests = fakeWikidata([], {})
  assert.deepEqual(await searchPlaces('zzzz', known), [])
  assert.equal(requests.length, 1)
})

test('the Worker rejects empty and overlong searches, and reports Wikidata failures', async () => {
  const ask = (q) => searchResponse(new URL(`https://example.com/api/search?q=${encodeURIComponent(q)}`), known, {})
  assert.equal((await ask('   ')).status, 400)
  assert.equal((await ask('x'.repeat(101))).status, 400)

  globalThis.fetch = async () => new Response('busy', { status: 503 })
  const failed = await ask('italy')
  assert.equal(failed.status, 502)
  assert.equal(failed.headers.get('Cache-Control'), 'no-store')

  // Wikidata reports its own errors with status 200.
  globalThis.fetch = async () => Response.json({ error: { code: 'ratelimited' } })
  assert.equal((await ask('italy')).status, 502)

  fakeWikidata([], {})
  const none = await ask('zzzz')
  assert.equal(none.status, 200)
  assert.equal(none.headers.get('Cache-Control'), 'no-store')

  fakeWikidata([{ id: 'Q38', label: 'Italy' }], { Q38: [42.5, 12.5] })
  const ok = await ask('  italy ')
  assert.match(ok.headers.get('Cache-Control'), /max-age=86400/)
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).results[0].kind, 'country')
})

const camino = {
  id: 'Q41150', name: 'Camino de Santiago', description: 'pilgrim routes', names: ['Del Camino', 'Chemin de Saint-Jacques'],
  longitude: -8.54, latitude: 42.88, articles: 78,
}
const portuguese = { ...camino, id: 'Q1029533', name: 'Portuguese Way', names: ['Camino Portugués'], articles: 15 }
const withTrails = { ...known, trails: [portuguese, camino] }

test('finds a trail by our own names for it, ahead of an equal match in Wikidata', async () => {
  fakeWikidata([{ id: 'Q128437070', label: 'Camino de Santiago', match: { type: 'label' } }], { Q128437070: [42.5, -4, 1] })
  const results = await searchPlaces('camino de santiago', withTrails)
  assert.deepEqual(results.map(({ id }) => id), ['Q41150', 'Q128437070'])
  assert.deepEqual(results[0], {
    id: 'Q41150', name: 'Camino de Santiago', description: 'pilgrim routes', kind: 'place', longitude: -8.54, latitude: 42.88,
  })
})

test('finds a trail Wikidata has no match for, without accents, and lists it once', async () => {
  fakeWikidata([], {})
  assert.deepEqual((await searchPlaces('Del camino', withTrails)).map(({ id }) => id), ['Q41150'])
  assert.deepEqual((await searchPlaces('camino portugues', withTrails)).map(({ id }) => id), ['Q1029533'])
  assert.deepEqual(await searchPlaces('cam', withTrails), [])
  fakeWikidata([{ id: 'Q41150', label: 'Way of Saint James', match: { type: 'alias' } }], { Q41150: [42.88, -8.54, 78] })
  assert.deepEqual((await searchPlaces('camino', withTrails)).map(({ id }) => id), ['Q41150', 'Q1029533'])
})
