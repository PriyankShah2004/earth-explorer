// Builds public/data/river-lines.json: the course of the world's larger rivers, for highlighting them
// on the globe. From Natural Earth (public domain, naturalearthdata.com). Run with `npm run build:rivers`.
// Raw downloads are cached in data/raw/ (gitignored); the output is committed.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import mapshaper from 'mapshaper'

const SOURCE =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson'
const RAW = 'data/raw/ne_10m_rivers_lake_centerlines.geojson'
const CANDIDATES = 'data/raw/river-candidates.json'
const OUT = 'public/data/river-lines.json'

mkdirSync('data/raw', { recursive: true })
if (!existsSync(RAW)) {
  const response = await fetch(SOURCE)
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${SOURCE}`)
  writeFileSync(RAW, Buffer.from(await response.arrayBuffer()))
}

/** Local names and misspellings (Natural Earth lost some accented letters) of rivers named otherwise elsewhere. */
const SAME_AS = {
  'Huang': 'Yellow', 'Al Furat': 'Euphrates', 'Firat': 'Euphrates', 'Dicle': 'Tigris', 'Rhein': 'Rhine',
  'Rhne': 'Rhône', 'Drau': 'Drava', 'Ertis': 'Irtysh', 'Yenisey': 'Yenisei', 'Verkhniy Yenisey': 'Yenisei', 'Dnepre': 'Dnieper', 'Nu': 'Salween',
  'Kiz?lirmak': 'Kızılırmak', 'Byk Menderes': 'Büyük Menderes', 'Tornelven': 'Torne', 'Klarlven': 'Klarälven',
  'Gta lv': 'Göta älv', 'Lule lv': 'Lule', 'ngermanlven': 'Ångermanälven', 'Skelleftelven': 'Skellefte',
  'Dihang': 'Brahmaputra', 'Shabeelle': 'Shebelle', 'Shebele': 'Shebelle', 'Bénoué': 'Benue',
  'Mahäna Nadï': 'Mahanadi', 'Godävari': 'Godavari', 'Ghäghara': 'Ghaghara', 'Zarafshon': 'Zeravshan', 'Pnuco': 'Pánuco',
}

/** Rivers whose line stops far short of Wikidata's source and mouth, or closer to another river's. */
const BY_HAND = { Yangtze: 'Q5413', Congo: 'Q3503', Yenisei: 'Q78707' }

/** One piece of river: its possible names and its lines. A river often comes in several pieces. */
const pieces = JSON.parse(readFileSync(RAW, 'utf8'))
  .features.filter((f) => f.geometry)
  .map(({ properties: p, geometry }) => ({
    // Number 103 is the Snake, though most of it is labelled Columbia (which is number 64).
    names: p.rivernum === 103 ? ['Snake'] : [...new Set([p.name_en, p.name, p.name_alt].filter(Boolean).map((name) => name.replace(/\s+/g, ' ').trim()).flatMap((name) => SAME_AS[name] ?? name))],
    lines: geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates,
  }))
  .filter((piece) => piece.names.length)

/*
 * Natural Earth's rivers have no Wikidata IDs, so they are matched by name and location: the river
 * in Wikidata has the same name, and its source or mouth is on or near the line.
 */
const BATCH = 25
/** Bare names shared by too many things for Wikidata to check in time; "… River" still finds them. */
const tooCommon = new Set()
const variants = (name) => [...(tooCommon.has(name) ? [] : [name]), `${name} River`, `River ${name}`, `Río ${name}`, `Rio ${name}`]

// The hint makes Wikidata check the few matches, rather than list every river first: 10 times faster.
async function askWikidata(names) {
  const values = names
    .flatMap(variants)
    .flatMap((name) => ['en', 'mul', 'es', 'fr'].map((language) => `${JSON.stringify(name)}@${language}`))
  const query = `SELECT DISTINCT ?name ?item ?at ?articles WHERE {
    VALUES ?name { ${values.join(' ')} }
    ?item rdfs:label|skos:altLabel ?name; p:P625/ps:P625 ?at; wikibase:sitelinks ?articles.
    ?item wdt:P31/wdt:P279* wd:Q4022. hint:Prior hint:gearing "forward". }`
  for (let attempt = 1; ; attempt++) {
    const response = await fetch('https://query.wikidata.org/sparql', {
      method: 'POST',
      headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'globe-build-script/1.0' },
      body: new URLSearchParams({ query }),
      signal: AbortSignal.timeout(20_000),
    }).catch((error) => ({ ok: false, status: error.message }))
    if (response.ok) {
      const { results } = await response.json()
      return results.bindings.map(({ name, item, at, articles }) => ({
        name: name.value,
        id: item.value.split('/').pop(),
        at: at.value.match(/-?[\d.]+/g).map(Number),
        articles: Number(articles.value),
      }))
    }
    // Out of time: one of the names is very common. Ask about fewer at once until that one is alone.
    if (response.status === 500 || response.status === 504 || /timeout/.test(response.status)) {
      if (names.length > 1) {
        const middle = names.length >> 1
        return [...(await askWikidata(names.slice(0, middle))), ...(await askWikidata(names.slice(middle)))]
      }
      if (!tooCommon.has(names[0])) {
        console.log(`Too common to look up on its own: ${names[0]}`)
        tooCommon.add(names[0])
        return askWikidata(names)
      }
    }
    if (attempt === 4) throw new Error(`Wikidata answered ${response.status}`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 5_000))
  }
}

// Saved after every batch, so a run that fails partway carries on where it stopped.
const answers = existsSync(CANDIDATES) ? JSON.parse(readFileSync(CANDIDATES, 'utf8')) : { asked: [], found: [] }
const asked = new Set(answers.asked)
const names = [...new Set(pieces.flatMap((piece) => piece.names))].filter((name) => !asked.has(name))
for (let i = 0; i < names.length; i += BATCH) {
  const batch = names.slice(i, i + BATCH)
  answers.found.push(...(await askWikidata(batch)))
  answers.asked.push(...batch)
  writeFileSync(CANDIDATES, JSON.stringify(answers))
  console.log(`Asked Wikidata about ${batch.length} names, ${names.length - i - batch.length} to go`)
}
const candidates = Map.groupBy(answers.found, ({ name }) => name)

/** Degrees between a point and the nearest point of some lines; close enough for telling rivers apart. */
function distance([x, y], lines) {
  let best = Infinity
  const narrowing = Math.cos((y * Math.PI) / 180)
  for (const line of lines) for (const [px, py] of line) best = Math.min(best, Math.hypot((px - x) * narrowing, py - y))
  return best
}

// Pieces that share a name and are this close (degrees) are one river: lakes and deltas leave gaps.
// Joined, because only a river's ends are near Wikidata's locations.
const JOIN = 1
/** How far Wikidata's source or mouth may be from the line; the second is tried if nothing is nearer. */
const NEAR = [0.35, 1.2]
const rivers = []
const ends = (lines) => lines.flatMap((line) => [line[0], line.at(-1)])
const left = [...pieces]
while (left.length) {
  const river = { names: new Set(), lines: [] }
  const queue = [left.pop()]
  while (queue.length) {
    const piece = queue.pop()
    river.lines.push(...piece.lines)
    for (const name of piece.names) river.names.add(name)
    for (let i = left.length - 1; i >= 0; i--) {
      const joined =
        left[i].names.some((name) => piece.names.includes(name)) &&
        (ends(left[i].lines).some((end) => distance(end, piece.lines) < JOIN) ||
          ends(piece.lines).some((end) => distance(end, left[i].lines) < JOIN))
      if (joined) queue.push(...left.splice(i, 1))
    }
  }
  rivers.push(river)
}

const byId = new Map()
const unmatched = []
for (const river of rivers) {
  const sameName = [...river.names]
    .flatMap(variants)
    .flatMap((name) => candidates.get(name) ?? [])
    .map((candidate) => ({ ...candidate, away: distance(candidate.at, river.lines) }))
    .sort((a, b) => b.articles - a.articles)
  const match = sameName.find(({ away }) => away < NEAR[0]) ?? sameName.find(({ away }) => away < NEAR[1])
  const byHand = [...river.names].map((name) => BY_HAND[name]).find(Boolean)
  if (!match && !byHand) {
    unmatched.push([...river.names][0])
    continue
  }
  const id = byHand ?? match.id
  if (byId.has(id)) byId.get(id).push(...river.lines)
  else byId.set(id, [...river.lines])
}

const features = [...byId].map(([q, coordinates]) => ({
  type: 'Feature',
  properties: { q, t: 'River' },
  geometry: { type: 'MultiLineString', coordinates },
}))
const output = await mapshaper.applyCommands(
  '-i rivers.json -simplify 40% keep-shapes -o rivers.json format=topojson quantization=400000',
  { 'rivers.json': JSON.stringify({ type: 'FeatureCollection', features }) },
)
writeFileSync(OUT, output['rivers.json'])
console.log(`${unmatched.length} without a match: ${unmatched.join(', ')}`)
console.log(`${OUT}: ${features.length} rivers, ${(statSync(OUT).size / 1024).toFixed(0)} KB`)
