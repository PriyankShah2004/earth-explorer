// Place search: which Wikidata matches become results. Wikidata is faked: no network.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { searchPlaces } from '../src/places/search-source.ts'
import { searchResponse } from '../worker/search.ts'

const realFetch = globalThis.fetch
afterEach(() => (globalThis.fetch = realFetch))

const known = { country: new Set(['Q38']), state: new Set(['Q816']), areaCenters: { Q5456: [-72, -20] } }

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
        return { title, coordinates: [{ lat, lon }], pageprops: articles ? { 'wb-sitelinks': String(articles) } : undefined }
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

  fakeWikidata([{ id: 'Q38', label: 'Italy' }], { Q38: [42.5, 12.5] })
  const ok = await ask('  italy ')
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).results[0].kind, 'country')
})
