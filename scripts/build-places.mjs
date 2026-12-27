// Builds the place-name files the globe loads (labels, sidebar facts, cities), from Natural Earth
// (public domain, naturalearthdata.com). Run with `npm run build:places`.
// Raw downloads are cached in data/raw/ (gitignored); outputs in public/data/ are committed.
//
// Keys are shortened to keep the files small; src/places/places.ts expands them.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import mapshaper from 'mapshaper'

const SOURCE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson'
const RAW_DIR = 'data/raw'
const OUT_DIR = 'public/data'

mkdirSync(RAW_DIR, { recursive: true })
mkdirSync(OUT_DIR, { recursive: true })

async function readSource(name) {
  const path = `${RAW_DIR}/${name}.geojson`
  if (!existsSync(path)) {
    console.log(`Downloading ${name}…`)
    const response = await fetch(`${SOURCE}/${name}.geojson`)
    if (!response.ok) throw new Error(`Download failed (${response.status}): ${name}`)
    writeFileSync(path, Buffer.from(await response.arrayBuffer()))
  }
  return JSON.parse(readFileSync(path, 'utf8')).features.map(({ properties, geometry }) => ({ ...properties, geometry }))
}

const round = (value) => Math.round(value * 10_000) / 10_000
const clean = (value) => (value === null || value === undefined || value === '' ? undefined : value)

/**
 * How far north and south of its label point a shape reaches, in degrees: the room its name has to
 * move out of a city's way (labels.ts). Nothing if the point is outside the shape.
 */
function roomAround({ type, coordinates }, x, y) {
  let up = Infinity
  let down = Infinity
  let edgesAbove = 0
  for (const ring of (type === 'Polygon' ? [coordinates] : coordinates).flat()) {
    for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1]
      const [x2, y2] = ring[i]
      if (x1 > x === x2 > x) continue
      const edge = y1 + ((x - x1) / (x2 - x1)) * (y2 - y1)
      if (edge > y) {
        up = Math.min(up, edge - y)
        edgesAbove++
      } else down = Math.min(down, y - edge)
    }
  }
  if (edgesAbove % 2 === 0) return {}
  const short = (degrees) => Math.floor(degrees * 100) / 100 || undefined
  return { u: short(up), d: short(down) }
}

function write(file, places) {
  const path = `${OUT_DIR}/${file}`
  writeFileSync(path, JSON.stringify(places))
  console.log(`${path}: ${places.length} places, ${(statSync(path).size / 1024).toFixed(0)} KB`)
}

// Countries and territories.
const countries = await readSource('ne_10m_admin_0_countries')
// Natural Earth's label level for a few countries, raised to match their neighbours. Bosnia and
// Herzegovina is 4.5 against 4 for Croatia and Serbia, so its name appeared much later.
const COUNTRY_LABEL_LEVEL = { BIH: 4 }
const countryNames = new Map(countries.map((c) => [c.ADM0_A3, c.NAME_LONG]))

write(
  'country-places.json',
  countries.map((c) => ({
    id: c.ADM0_A3,
    n: c.NAME_LONG,
    // Formal name, only when it differs (e.g. "United States of America").
    f: clean(c.FORMAL_EN !== c.NAME_LONG ? c.FORMAL_EN : undefined),
    // Only clear-cut dependencies get a "Territory of …" line. Natural Earth's disputed and
    // indeterminate classifications are deliberately not shown.
    o: clean(
      c.TYPE === 'Dependency' || (c.TYPE === 'Country' && c.SOVEREIGNT !== c.ADMIN) ? c.SOVEREIGNT : undefined,
    ),
    ct: clean(c.CONTINENT),
    sr: clean(c.SUBREGION),
    p: c.POP_EST > 0 ? c.POP_EST : undefined,
    py: clean(c.POP_YEAR),
    w: clean(c.WIKIDATAID),
    x: round(c.LABEL_X),
    y: round(c.LABEL_Y),
    m: COUNTRY_LABEL_LEVEL[c.ADM0_A3] ?? c.MIN_LABEL,
  })),
)

// States, provinces and other first-level divisions.
const states = await readSource('ne_10m_admin_1_states_provinces')
write(
  'state-places.json',
  states
    // A few unnamed areas (parts of Antarctica, small islands) have nothing to label.
    .filter((s) => s.name_en || s.name)
    .map((s) => ({
      // Natural Earth's own code: unique, unlike ISO 3166-2 (e.g. Bosnia's cantons share one).
      id: s.adm1_code,
      n: s.name_en || s.name,
      t: clean(s.type_en),
      c: countryNames.get(s.adm0_a3) ?? s.admin,
      w: clean(s.wikidataid),
      x: round(s.longitude),
      y: round(s.latitude),
      ...roomAround(s.geometry, s.longitude, s.latitude),
      m: s.min_label,
    })),
)

// Cities and towns, for labels only (for now). Natural Earth's MIN_ZOOM says from which web-map
// zoom level each should be labelled, so big cities appear first as you zoom in.
const cities = await readSource('ne_10m_populated_places')
const cityPlaces = cities
  .map((c) => ({
    n: c.NAME_EN || c.NAME,
    // National capitals get a marked dot.
    k: c.ADM0CAP === 1 ? 1 : undefined,
    w: clean(c.WIKIDATAID),
    x: round(c.LONGITUDE),
    y: round(c.LATITUDE),
    m: c.MIN_ZOOM,
  }))
  // Most important first, so the file reads sensibly and ties favour bigger places.
  .sort((a, b) => a.m - b.m)
write('city-places.json', cityPlaces)

// The IDs the Worker accepts (worker/index.ts): part of its code, not served to browsers.
const ids = (features, key) => [...new Set(features.map((f) => f[key]).filter(Boolean))].sort()
writeFileSync(
  'worker/place-ids.json',
  JSON.stringify({ country: ids(countries, 'WIKIDATAID'), state: ids(states, 'wikidataid') }),
)

// State and province outlines, for finding which one was clicked. Only what's needed for that is
// kept: each shape's state id (`s`, empty for the few unnamed areas) and country id (`c`).
// Simplified and rounded to about 100 m, which is plenty for telling where a click landed.
const shapesPath = `${OUT_DIR}/state-shapes.json`
await mapshaper.runCommands(
  [
    `-i ${RAW_DIR}/ne_10m_admin_1_states_provinces.geojson`,
    `-each "s = name_en || name ? adm1_code : '', c = adm0_a3"`,
    '-filter-fields s,c',
    '-simplify 10% keep-shapes',
    `-o ${shapesPath} format=topojson quantization=200000`,
  ].join(' '),
)
console.log(`${shapesPath}: ${(statSync(shapesPath).size / 1024).toFixed(0)} KB`)
