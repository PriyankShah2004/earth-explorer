import { loadShapes } from '../layers/topojson'

/** What lies under a point on the globe: its country, and its state/province when it has one. */
export interface Region {
  countryId: string
  stateId?: string
}

interface IndexedShape {
  region: Region
  rings: number[][]
  /** Bounding box, to skip most shapes without testing their outlines. */
  west: number
  south: number
  east: number
  north: number
}

let shapesPromise: Promise<IndexedShape[]> | undefined

/** Starts loading the state/province outlines (about 0.5 MB compressed), if not already. */
export function preloadRegions(): Promise<IndexedShape[]> {
  shapesPromise ??= loadShapes('/data/state-shapes.json').then((shapes) =>
    shapes.map(({ properties, rings }) => {
      let [west, south, east, north] = [180, 90, -180, -90]
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) {
          west = Math.min(west, ring[i])
          east = Math.max(east, ring[i])
          south = Math.min(south, ring[i + 1])
          north = Math.max(north, ring[i + 1])
        }
      }
      return { region: { countryId: properties.c, stateId: properties.s || undefined }, rings, west, south, east, north }
    }),
  )
  shapesPromise.catch(() => (shapesPromise = undefined))
  return shapesPromise
}

/** The country and state/province at a longitude/latitude, or undefined over the sea. */
export async function regionAt(longitude: number, latitude: number): Promise<Region | undefined> {
  const shapes = await preloadRegions()
  // Some outlines overlap a smaller one inside them (Rome's region covers Vatican City), so the
  // smallest match wins.
  let best: IndexedShape | undefined
  let bestArea = Infinity
  for (const shape of shapes) {
    if (longitude < shape.west || longitude > shape.east || latitude < shape.south || latitude > shape.north) continue
    const area = (shape.east - shape.west) * (shape.north - shape.south)
    if (area < bestArea && contains(shape.rings, longitude, latitude)) {
      best = shape
      bestArea = area
    }
  }
  return best?.region
}

/** Even-odd point-in-polygon test across all rings, so holes (e.g. enclaves) are excluded. */
function contains(rings: number[][], x: number, y: number): boolean {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [xi, yi, xj, yj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}
