// Builds public/data/attractions.json: the most visited places in each country and each
// state/province, keyed by the place's Wikidata ID. Shown in the sidebar's "Known for" tab.
// Run with `npm run build:attractions` (needs `npm run build:places` to have downloaded Natural Earth).
//
// "Most visited" uses Wikidata's "visitors per year" (P1174), which ~16,000 attractions have.
// Done at build time because Wikidata's query service is far too slow for per-place questions
// ("most visited places in Ohio?") at click time, but answers for the whole world in seconds.
// Places get their country from Wikidata and their state from their coordinates, matched
// against Natural Earth's state/province outlines.
//
// Each entry: [id, name, Commons image or null, visitors or null, year or null, longitude, latitude].
//
// Countries with no visitor counts at all get their most famous places instead (see
// famous-places.mjs); those entries have null where the visitor count would be.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { famousPlaces } from './famous-places.mjs'

const OUT = 'public/data/attractions.json'
const PER_PLACE = 12

/**
 * Things with a visitor count that aren't attractions: libraries (counted by library visits),
 * cities and settlements, events such as world's fairs, military bases, shopping centres (their
 * shopper counts would crowd out landmarks), and single rides inside a theme park.
 */
const EXCLUDED_TYPES = new Set([
  'Q7075', // library
  'Q28564', // public library
  'Q26271642', // library network
  'Q16860836', // library district of the United States
  'Q856584', // library building
  'Q515', // city
  'Q1093829', // city in the United States
  'Q1549591', // big city
  'Q486972', // human settlement
  'Q17343829', // unincorporated community
  'Q5119', // capital city
  'Q172754', // world's fair
  'Q464980', // exhibition
  'Q245016', // military base
  'Q11315', // shopping center
  'Q472577', // retail park
  'Q1144661', // amusement ride
  'Q204832', // roller coaster
  'Q2389789', // steel roller coaster
  'Q1193657', // dark ride
])

const query = async (sparql) => {
  const response = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: {
      Accept: 'application/sparql-results+json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'earth-explorer-build/1.0 (https://github.com/PriyankShah2004/earth-explorer)',
    },
    body: new URLSearchParams({ query: sparql }),
  })
  if (!response.ok) throw new Error(`Wikidata query failed (${response.status})`)
  return (await response.json()).results.bindings
}

/** About 10 m: plenty for a pin. */
const round = (degrees) => Math.round(degrees * 10_000) / 10_000
const qid = (uri) => uri.slice(uri.lastIndexOf('/') + 1)

console.log('Querying Wikidata…')
const [counts, details, types, parts] = await Promise.all([
  // Every visitor count, with the year it's for when given.
  query(`SELECT ?item ?visitors ?time WHERE {
    ?item p:P1174 ?statement. ?statement ps:P1174 ?visitors; wikibase:rank ?rank.
    FILTER(?rank != wikibase:DeprecatedRank)
    OPTIONAL { ?statement pq:P585 ?time }
  }`),
  query(`SELECT ?item (SAMPLE(?label) AS ?name) (SAMPLE(?coord) AS ?point) (SAMPLE(?image) AS ?photo)
      (GROUP_CONCAT(DISTINCT ?country) AS ?countries) WHERE {
    ?item wdt:P1174 []; wdt:P625 ?coord; rdfs:label ?label FILTER(lang(?label) = "en")
    OPTIONAL { ?item wdt:P17 ?country }
    OPTIONAL { ?item wdt:P18 ?image }
  } GROUP BY ?item`),
  query(`SELECT ?item ?type WHERE { ?item wdt:P1174 []; wdt:P31 ?type }`),
  // Rides and buildings that are part of something else with its own count (a ride inside
  // Disneyland, a museum's building), so the same visitors aren't listed twice.
  query(`SELECT ?item WHERE { ?item wdt:P1174 []; (wdt:P361|wdt:P466|wdt:P276) ?parent. ?parent wdt:P1174 [] }`),
])

// Latest count per place (or the largest, when no year is given).
const latest = new Map()
for (const row of counts) {
  const id = qid(row.item.value)
  const visitors = Number(row.visitors.value)
  // "Unknown value" statements come back as an identifier, not a number.
  if (Number.isNaN(visitors)) continue
  const year = row.time ? Number.parseInt(row.time.value.slice(0, 4), 10) : undefined
  const current = latest.get(id)
  if (
    !current ||
    (year ?? 0) > (current.year ?? 0) ||
    ((year ?? 0) === (current.year ?? 0) && visitors > current.visitors)
  ) {
    latest.set(id, { visitors, year })
  }
}

const excluded = new Set([
  ...types.filter((row) => EXCLUDED_TYPES.has(qid(row.type.value))).map((row) => qid(row.item.value)),
  ...parts.map((row) => qid(row.item.value)),
])

const states = JSON.parse(readFileSync('data/raw/ne_10m_admin_1_states_provinces.geojson', 'utf8'))
  .features.filter((feature) => feature.properties.wikidataid && feature.geometry)
  .map((feature) => ({ id: feature.properties.wikidataid, polygons: polygonsOf(feature.geometry), box: boxOf(feature.geometry) }))

const byPlace = {}
for (const row of details) {
  const id = qid(row.item.value)
  const count = latest.get(id)
  if (!count || count.visitors <= 0 || excluded.has(id)) continue
  const match = row.point.value.match(/Point\(([-\d.e]+) ([-\d.e]+)\)/)
  const image = row.photo ? decodeURIComponent(row.photo.value.slice(row.photo.value.lastIndexOf('/') + 1)) : null
  const point = match ? [round(Number(match[1])), round(Number(match[2]))] : [null, null]
  const entry = [id, row.name.value, image, count.visitors, count.year ?? null, ...point]

  const places = new Set(row.countries.value.split(' ').filter(Boolean).map(qid))
  if (match) {
    const [x, y] = [Number(match[1]), Number(match[2])]
    const state = states.find(
      ({ box, polygons }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && polygons.some((rings) => inside(rings, x, y)),
    )
    if (state) places.add(state.id)
  }
  for (const place of places) (byPlace[place] ??= []).push(entry)
}
for (const [place, list] of Object.entries(byPlace)) {
  // A museum and "<museum> building" can both carry the same count; keep the museum.
  const names = new Set(list.map((entry) => entry[1]))
  byPlace[place] = list
    .filter((entry) => !(entry[1].endsWith(' building') && names.has(entry[1].slice(0, -' building'.length))))
    .sort((a, b) => b[3] - a[3])
    .slice(0, PER_PLACE)
}

const uncounted = JSON.parse(readFileSync('public/data/country-places.json', 'utf8'))
  .map((country) => country.w)
  .filter((id) => id && !byPlace[id])
console.log(`Finding famous places for ${uncounted.length} countries without visitor counts (a few minutes)…`)
Object.assign(byPlace, await famousPlaces([...new Set(uncounted)], PER_PLACE))

writeFileSync(OUT, JSON.stringify(byPlace))
console.log(`${OUT}: ${Object.keys(byPlace).length} places, ${(statSync(OUT).size / 1024).toFixed(0)} KB`)

function polygonsOf(geometry) {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
}

function boxOf(geometry) {
  const box = [180, 90, -180, -90]
  for (const rings of polygonsOf(geometry)) {
    for (const [x, y] of rings[0]) {
      box[0] = Math.min(box[0], x)
      box[1] = Math.min(box[1], y)
      box[2] = Math.max(box[2], x)
      box[3] = Math.max(box[3], y)
    }
  }
  return box
}

/** Even-odd point-in-polygon test over a polygon's rings (outer ring plus holes). */
function inside(rings, x, y) {
  let result = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result
    }
  }
  return result
}
