// Builds the Camino de Santiago: public/data/trail-lines.json (the routes' paths, for highlighting them
// on the globe) and src/places/trails.json (their names, for search). Paths are from OpenStreetMap,
// © OpenStreetMap contributors, under the Open Database License (openstreetmap.org/copyright).
// Run with `npm run build:trails`. Downloads are cached in data/raw/ (gitignored); output is committed.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import mapshaper from 'mapshaper'

const OUT = 'public/data/trail-lines.json'
const NAMES_OUT = 'src/places/trails.json'
const HEADERS = { 'User-Agent': 'globe-build-script/1.0' }

/** OpenStreetMap's relation for the whole network: 45 or so routes, from Slovakia to Santiago. */
const NETWORK = 153968
/** The same path for bicycles. */
const LEFT_OUT = new Set([385135])
/** Well-known routes the network relation lacks. */
const PORTUGUESE_COAST = [17600329, 18091699, 18091819, 18165121, 18168169, 18173128, 18173296, 12786089]
const PORTUGUESE = [12786090, 7684546]
const EXTRA = [241329, 2163937, 385098, 1102966, ...PORTUGUESE_COAST, ...PORTUGUESE]

/**
 * The routes that open on their own, by Wikidata ID; `names` are what people might search for besides
 * the name. The network itself lights up every route.
 */
const TRAILS = [
  { id: 'Q41150', name: 'Camino de Santiago', description: 'network of pilgrim routes across Europe to Santiago de Compostela, Spain', relations: [NETWORK, ...EXTRA], names: ['Way of Saint James', 'Way of St James', 'Way of St. James', 'St James Way', 'Camino', 'El Camino', 'Del Camino', 'The Camino', 'El Camino de Santiago', 'Chemin de Saint-Jacques', 'Jakobsweg'] },
  { id: 'Q1029584', name: 'French Way', description: 'the best-known Camino de Santiago route, across northern Spain', relations: [2163573], names: ['Camino Francés'] },
  { id: 'Q1029533', name: 'Portuguese Way', description: 'Camino de Santiago routes through Portugal', relations: [...PORTUGUESE, ...PORTUGUESE_COAST], names: ['Camino Portugués', 'Caminho Português', 'Camino Portuguese'] },
  { id: 'Q829469', name: 'Northern Way', description: "Camino de Santiago route along Spain's north coast", relations: [19001007], names: ['Camino del Norte'] },
  { id: 'Q929491', name: 'Camino Primitivo', description: 'Camino de Santiago route from Oviedo, the oldest one', relations: [19298101], names: ['Primitive Way', 'Original Way'] },
  { id: 'Q5795426', name: 'English Way', description: 'Camino de Santiago routes from Ferrol and A Coruña', relations: [1102966], names: ['Camino Inglés'] },
  { id: 'Q1754499', name: 'Vía de la Plata', description: 'Camino de Santiago route from Seville north through western Spain', relations: [241329], names: ['Silver Way', 'Camino Vía de la Plata'] },
  { id: 'Q2274548', name: 'Aragonese Way', description: 'Camino de Santiago route through Aragon, Spain', relations: [2163937], names: ['Camino Aragonés'] },
  { id: 'Q31281727', name: 'Camino Finisterre', description: 'Camino de Santiago route from Santiago on to the Atlantic coast', relations: [385098], names: ['Camino de Finisterre', 'Camino Fisterra', 'Camino a Fisterra'] },
  { id: 'Q996686', name: 'Via Podiensis', description: 'Camino de Santiago route through France from Le Puy', relations: [138227], names: ['Le Puy Way', 'Le Puy Camino', 'Camino de Le Puy'] },
  { id: 'Q380251', name: 'Via Turonensis', description: 'Camino de Santiago route through France from Paris and Tours', relations: [187781], names: ['Voie de Tours', 'Tours Way'] },
  { id: 'Q3478746', name: 'Via Lemovicensis', description: 'Camino de Santiago route through France from Vézelay', relations: [14900298], names: ['Voie de Vézelay', 'Vézelay Way'] },
  { id: 'Q1483227', name: 'Via Tolosana', description: 'Camino de Santiago route through France from Arles', relations: [389715], names: ["Voie d'Arles", 'Arles Way'] },
]

mkdirSync('data/raw', { recursive: true })

/** Some routes with everything in them, and the paths' coordinates. */
async function download(file, ids) {
  const path = `data/raw/${file}.json`
  if (!existsSync(path)) {
    console.log(`Downloading ${file} from OpenStreetMap…`)
    const query = `[out:json][timeout:280];(relation(id:${ids.join()});>>;)->.all;rel.all;out body;way.all;out skel geom;`
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: HEADERS,
      body: new URLSearchParams({ data: query }),
    })
    if (!response.ok) throw new Error(`OpenStreetMap answered ${response.status}`)
    const body = await response.text()
    const { remark } = JSON.parse(body)
    if (remark) throw new Error(`OpenStreetMap's answer is incomplete: ${remark}`)
    writeFileSync(path, body)
  }
  return JSON.parse(readFileSync(path, 'utf8')).elements
}

const relations = new Map()
const ways = new Map()
for (const [file, ids] of [['osm-camino-network', [NETWORK]], ['osm-camino-extra', EXTRA]]) {
  for (const element of await download(file, ids)) (element.type === 'relation' ? relations : ways).set(element.id, element)
}

/** Every path in a route, through its stages; a Set, since stages can repeat a path. */
function pathsOf(id, paths = new Set(), seen = new Set()) {
  if (seen.has(id) || LEFT_OUT.has(id)) return paths
  seen.add(id)
  const relation = relations.get(id)
  if (!relation) throw new Error(`OpenStreetMap has no route ${id}`)
  for (const { type, ref } of relation.members ?? []) {
    if (type === 'way') paths.add(ref)
    if (type === 'relation') pathsOf(ref, paths, seen)
  }
  return paths
}

const features = TRAILS.map(({ id, relations }) => {
  const paths = new Set(relations.flatMap((relation) => [...pathsOf(relation)]))
  const coordinates = [...paths]
    .map((path) => ways.get(path)?.geometry?.map(({ lon, lat }) => [lon, lat]))
    .filter((line) => line?.length > 1)
  return { type: 'Feature', properties: { q: id, t: 'Pilgrim route' }, geometry: { type: 'MultiLineString', coordinates } }
})

// Joined first (-dissolve): OpenStreetMap splits a route at every street corner, and simplifying
// keeps the ends of each piece. 100 m is finer than the line is wide at any zoom that shows a route.
const joined = await mapshaper.applyCommands('-i in.json -dissolve q copy-fields=t -o joined.json format=geojson', {
  'in.json': JSON.stringify({ type: 'FeatureCollection', features }),
})
const output = await mapshaper.applyCommands(
  '-i joined.json -simplify interval=100 keep-shapes -o trails.json format=topojson quantization=200000',
  { 'joined.json': joined['joined.json'] },
)
writeFileSync(OUT, output['trails.json'])

// Search ranks by how many Wikipedias write about a place; it also needs a spot on the route,
// since Wikidata has none for some.
const response = await fetch(
  `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${TRAILS.map(({ id }) => id).join('|')}&props=sitelinks&format=json`,
  { headers: HEADERS },
)
if (!response.ok) throw new Error(`Wikidata answered ${response.status}`)
const { entities } = await response.json()
const SANTIAGO = [-8.5446, 42.8806]
const names = TRAILS.map(({ id, name, description, names }, i) => {
  // The end nearest Santiago, where they all lead.
  const away = ([x, y]) => Math.hypot((x - SANTIAGO[0]) * 0.73, y - SANTIAGO[1])
  const [longitude, latitude] = features[i].geometry.coordinates.flat().reduce((best, at) => (away(at) < away(best) ? at : best))
  const round = (value) => Math.round(value * 1e4) / 1e4
  const articles = Object.keys(entities[id].sitelinks ?? {}).length
  return { id, name, description, names, longitude: round(longitude), latitude: round(latitude), articles }
})
writeFileSync(NAMES_OUT, `${JSON.stringify(names, null, 2)}\n`)
console.log(`${OUT}: ${features.length} routes, ${(statSync(OUT).size / 1024).toFixed(0)} KB`)
