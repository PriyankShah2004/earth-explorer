// Builds public/data/area-shapes.json and worker/area-centers.json: outlines of natural regions (the Alps, the Sahara) and US
// national parks, for highlighting them on the globe. From Natural Earth (public domain,
// naturalearthdata.com). Run with `npm run build:areas`, after `npm run build:places`.
// Raw downloads are cached in data/raw/ (gitignored); the output is committed.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import mapshaper from 'mapshaper'

const SOURCE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson'
const RAW_DIR = 'data/raw'
const OUT = 'public/data/area-shapes.json'

mkdirSync(RAW_DIR, { recursive: true })

async function download(name) {
  const path = `${RAW_DIR}/${name}.geojson`
  if (!existsSync(path)) {
    console.log(`Downloading ${name}…`)
    const response = await fetch(`${SOURCE}/${name}.geojson`)
    if (!response.ok) throw new Error(`Download failed (${response.status}): ${name}`)
    writeFileSync(path, Buffer.from(await response.arrayBuffer()))
  }
  return path
}

/** What the sidebar calls each Natural Earth class. Classes not listed (continents) are left out. */
const TYPES = {
  'Range/mtn': 'Mountains',
  Foothills: 'Foothills',
  Island: 'Island',
  'Island group': 'Islands',
  Coast: 'Coast',
  'Pen/cape': 'Peninsula',
  Peninsula: 'Peninsula',
  Isthmus: 'Isthmus',
  Desert: 'Desert',
  Plateau: 'Plateau',
  Plain: 'Plain',
  Lowland: 'Lowland',
  Basin: 'Basin',
  Depression: 'Depression',
  Valley: 'Valley',
  Gorge: 'Canyon',
  Delta: 'River delta',
  Wetlands: 'Wetlands',
  Tundra: 'Tundra',
  Lake: 'Lakes',
  Geoarea: 'Region',
}

/**
 * Shapes whose Wikidata ID is another place's (checked against Wikidata's coordinates, 2026-12-21),
 * or that repeat a better outline's ID. "Null Island" is a joke at 0°, 0°.
 */
const LEFT_OUT = new Set([
  'Serra do Espinhaço',
  'Superior Upland',
  'CRYSTAL MOUNTAINS',
  'CORD. OCCIDENTAL',
  'CORD. CENTRAL', // two ranges, in Colombia and Peru, under one ID
  'ARCHIPEL DES COMORES',
  'GUIANA SHIELD',
  'PLANALTO CENTRAL',
  'Null Island',
])
/** Natural Earth gives the Azores' Flores the ID of Indonesia's. */
const isWrongFlores = (feature) =>
  feature.properties.WIKIDATAID === 'Q148440' && JSON.stringify(feature.geometry.coordinates).startsWith('[[[-') // west of 0°
const isWrongCordillera = (feature) => feature.properties.WIKIDATAID === 'Q4794486'

/** Natural Earth's parks have no Wikidata IDs, so these are matched by hand from their Wikipedia articles. */
const PARK_IDS = {
  ANIA: 'Q488569', BADL: 'Q306216', BELA: 'Q820652', BIBE: 'Q1427197', BICA: 'Q4906951', BICY: 'Q478682',
  BISO: 'Q4906394', CAKR: 'Q2937254', CANA: 'Q5031230', CANY: 'Q541856', CARE: 'Q129902', CHIS: 'Q306193',
  CRLA: 'Q239304', CRMO: 'Q1139053', DENA: 'Q217136', DEVA: 'Q242111', DINO: 'Q1226698', ELMA: 'Q1324315',
  EVER: 'Q274131', GAAR: 'Q605657', GLAC: 'Q373567', GLBA: 'Q261577', GLCA: 'Q1373278', GRCA: 'Q220289',
  GRSA: 'Q609097', GRSM: 'Q464004', GRTE: 'Q222695', HAVO: 'Q205952', ISRO: 'Q163515', JOTR: 'Q735202',
  KATM: 'Q609902', KEFJ: 'Q841503', KICA: 'Q936623', KOVA: 'Q836264', LACH: 'Q3216452', LACL: 'Q712296',
  LAME: 'Q6476864', LAVO: 'Q1163542', MOJA: 'Q1943112', MORA: 'Q944329', NOAT: 'Q662726', NOCA: 'Q1163799',
  OLYM: 'Q372093', ORPI: 'Q1276829', PEFO: 'Q305949', PIRO: 'Q3382575', PORE: 'Q2100791', REDW: 'Q191824',
  ROLA: 'Q3442763', ROMO: 'Q777183', SAMO: 'Q7419799', SEQU: 'Q152660', SHEN: 'Q1137401', SLBE: 'Q1585822',
  VOYA: 'Q1368788', WHSA: 'Q1200164', WRST: 'Q748597', YELL: 'Q351', YOSE: 'Q180402', YUCH: 'Q388928',
  ZION: 'Q205325',
}

const [regionsPath, parksPath] = await Promise.all([
  download('ne_10m_geography_regions_polys'),
  download('ne_10m_parks_and_protected_lands_area'),
])

// Regions come in far more detail than an approximate edge needs; parks are already small.
const simplified = await mapshaper.applyCommands(
  '-i regions.json -simplify 25% keep-shapes -o regions.json format=geojson precision=0.0001',
  { 'regions.json': readFileSync(regionsPath) },
)
const regions = JSON.parse(simplified['regions.json']).features
const parks = JSON.parse(readFileSync(parksPath, 'utf8')).features

// Countries and states already have outlines of their own.
const known = JSON.parse(readFileSync('worker/place-ids.json', 'utf8'))
const covered = new Set([...known.country, ...known.state])

const areas = [
  ...regions
    .filter((f) => f.geometry && TYPES[f.properties.FEATURECLA] && !LEFT_OUT.has(f.properties.NAME))
    .filter((f) => !isWrongFlores(f) && !isWrongCordillera(f))
    .map((f) => ({ ...f, properties: { q: f.properties.WIKIDATAID, t: TYPES[f.properties.FEATURECLA] } })),
  ...parks.map((f) => {
    const { unit_code: code, unit_type: type } = f.properties
    if (!PARK_IDS[code]) throw new Error(`No Wikidata ID for park ${code}`)
    return { ...f, properties: { q: PARK_IDS[code], t: type } }
  }),
].filter((f) => f.properties.q && !covered.has(f.properties.q))

// Some places come as several features (the Transantarctic Mountains): one shape each. Not with
// mapshaper's -dissolve2, which lets overlapping places (a park inside a mountain range) erase each other.
const byId = new Map()
for (const { properties, geometry } of areas) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const area = byId.get(properties.q)
  if (area) area.geometry.coordinates.push(...polygons)
  else byId.set(properties.q, { type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates: [...polygons] } })
}

// The middle of each area, for the Worker's search (areas.ts works out the same in the browser):
// Wikidata gives no location for many, such as the Andes.
const centers = {}
for (const [id, { geometry }] of byId) {
  const points = geometry.coordinates.flatMap(([outer]) => outer)
  const spanOf = (xs) => [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b))]
  let [west, east] = spanOf(points.map(([x]) => x))
  if (east - west > 180) {
    // Split by the 180° meridian, unless it really does circle the Earth.
    const across = spanOf(points.map(([x]) => (x < 0 ? x + 360 : x)))
    if (across[1] - across[0] < east - west) [west, east] = across
  }
  const [south, north] = spanOf(points.map(([, y]) => y))
  const longitude = (west + east) / 2
  const round = (value) => Math.round(value * 100) / 100
  centers[id] = [round(longitude > 180 ? longitude - 360 : longitude), round((south + north) / 2)]
}
writeFileSync('worker/area-centers.json', JSON.stringify(centers))

const output = await mapshaper.applyCommands('-i areas.json -o areas.json format=topojson quantization=200000', {
  'areas.json': JSON.stringify({ type: 'FeatureCollection', features: [...byId.values()] }),
})
writeFileSync(OUT, output['areas.json'])

const shapes = Object.values(JSON.parse(output['areas.json']).objects)[0].geometries
const empty = shapes.filter((shape) => !shape.type).map((shape) => shape.properties.q)
if (empty.length) throw new Error(`No outline left for ${empty.join(', ')}`)
console.log(`${OUT}: ${shapes.length} areas, ${(statSync(OUT).size / 1024).toFixed(0)} KB`)
