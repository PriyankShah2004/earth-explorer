import { loadLines, loadShapes, type LineShape, type Shape, type ShapeFile } from '../layers/topojson'
import type { Place } from './places'
import { boundsOf, regionArea, withoutMapEdges, type Bounds, type RegionArea } from './regions'
import trails from './trails.json'

/** A place with a shape of its own: a region or park (the Alps, Yosemite), a river, or a trail. */
export interface NaturalArea {
  /** E.g. "Mountains", "National Park", "River". */
  type: string
  area: RegionArea
  bounds: Bounds
}

let file: Promise<{ byId: Map<string, Shape>; outline: ShapeFile['outline'] }> | undefined

/** The outlines of about 1,000 natural areas (210 KB compressed), loaded once, when first needed. */
function loadAreas() {
  file ??= loadShapes('/data/area-shapes.json').then(({ shapes, outline }) => ({
    outline,
    byId: new Map(shapes.map((shape) => [shape.properties.q, shape])),
  }))
  file.catch(() => (file = undefined))
  return file
}

/** Rivers and trails, by Wikidata ID; each file is loaded once, when first needed. */
const lineFiles = new Map<string, Promise<Map<string, LineShape>>>()
function linesIn(url: string) {
  let file = lineFiles.get(url)
  if (!file) {
    file = loadLines(url).then((shapes) => new Map(shapes.map((shape) => [shape.properties.q, shape])))
    file.catch(() => lineFiles.delete(url))
    lineFiles.set(url, file)
  }
  return file
}

/** A river or trail: an area with no land, only its course. */
async function course(url: string, wikidataId: string): Promise<NaturalArea | undefined> {
  const shape = (await linesIn(url)).get(wikidataId)
  if (!shape) return undefined
  const outline = shape.lines()
  return { type: shape.properties.t, area: { polygons: [], outline }, bounds: boundsOf(outline) }
}

const trailIds = new Set(trails.map(({ id }) => id))

const shapeBounds = (shape: Shape) => boundsOf(shape.polygons.map(([outer]) => outer))

/** The shape of a natural region, park, river or trail, or undefined for places that have none (most do not). */
export async function naturalArea(wikidataId: string): Promise<NaturalArea | undefined> {
  if (trailIds.has(wikidataId)) return course('/data/trail-lines.json', wikidataId)
  const { byId, outline } = await loadAreas()
  const shape = byId.get(wikidataId)
  if (!shape) return course('/data/river-lines.json', wikidataId)
  return {
    type: shape.properties.t,
    area: { polygons: shape.polygons, outline: outline([shape]).flatMap(withoutMapEdges) },
    bounds: shapeBounds(shape),
  }
}

/** The middle of every natural area, for search. The Worker has the same list prebuilt (area-centers.json). */
export async function areaCenters(): Promise<Record<string, [number, number]>> {
  const { byId } = await loadAreas()
  return Object.fromEntries([...byId].map(([id, shape]) => [id, centerOf(shapeBounds(shape))]))
}

function centerOf({ west, south, east, north }: Bounds): [number, number] {
  const longitude = (west + east) / 2
  return [longitude > 180 ? longitude - 360 : longitude, (south + north) / 2]
}

/** The land any place covers, or the course of a river or trail, for highlighting it; undefined for places without an outline. */
export async function areaOf(place: Place): Promise<RegionArea | undefined> {
  return place.kind === 'place' ? (await naturalArea(place.id))?.area : regionArea(place)
}
