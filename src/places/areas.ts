import { loadShapes, type Shape, type ShapeFile } from '../layers/topojson'
import type { Place } from './places'
import { boundsOf, regionArea, withoutMapEdges, type Bounds, type RegionArea } from './regions'

/** A natural region or park with an outline of its own, e.g. the Alps or Yosemite. */
export interface NaturalArea {
  /** E.g. "Mountains", "National Park". */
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

const shapeBounds = (shape: Shape) => boundsOf(shape.polygons.map(([outer]) => outer))

/** The outline of a natural region or park, or undefined for places that have none (most do not). */
export async function naturalArea(wikidataId: string): Promise<NaturalArea | undefined> {
  const { byId, outline } = await loadAreas()
  const shape = byId.get(wikidataId)
  if (!shape) return undefined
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

/** The land any place covers, for highlighting it; undefined for places without an outline. */
export async function areaOf(place: Place): Promise<RegionArea | undefined> {
  return place.kind === 'place' ? (await naturalArea(place.id))?.area : regionArea(place)
}
