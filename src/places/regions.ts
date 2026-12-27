import { loadShapes, type Shape, type ShapeFile } from '../layers/topojson'
import type { CountryPlace, StatePlace } from './places'

/** What lies under a point on the globe: its country, and its state/province when it has one. */
export interface Region {
  countryId: string
  stateId?: string
}

interface IndexedShape {
  region: Region
  shape: Shape
  rings: number[][]
  /** Bounding box, to skip most shapes without testing their outlines. */
  west: number
  south: number
  east: number
  north: number
}

interface Regions {
  indexed: IndexedShape[]
  outline: ShapeFile['outline']
}

let regionsPromise: Promise<Regions> | undefined

/** Starts loading the state/province outlines (about 0.5 MB compressed), if not already. */
export function preloadRegions(): Promise<Regions> {
  regionsPromise ??= loadShapes('/data/state-shapes.json').then(({ shapes, outline }) => ({
    outline,
    indexed: shapes.map((shape) => {
      const { properties } = shape
      const rings = shape.polygons.flat()
      let [west, south, east, north] = [180, 90, -180, -90]
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) {
          west = Math.min(west, ring[i])
          east = Math.max(east, ring[i])
          south = Math.min(south, ring[i + 1])
          north = Math.max(north, ring[i + 1])
        }
      }
      const region = { countryId: properties.c, stateId: properties.s || undefined }
      return { region, shape, rings, west, south, east, north }
    }),
  }))
  regionsPromise.catch(() => (regionsPromise = undefined))
  return regionsPromise
}

/** The land a place covers, for drawing it on the globe. */
export interface RegionArea {
  /** Each polygon is an outer ring then any holes; rings are flat [lon, lat, …] lists in degrees. */
  polygons: number[][][]
  /** The place's outer edge, without the state borders inside a country; for a river or trail, its course. */
  outline: number[][]
}

/** How far something stretches, in degrees. East is past 180 for places across the 180° meridian. */
export interface Bounds {
  west: number
  south: number
  east: number
  north: number
}

export function boundsOf(rings: number[][]): Bounds {
  const measure = (shift: (longitude: number) => number): Bounds => {
    const bounds = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity }
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const x = shift(ring[i])
        bounds.west = Math.min(bounds.west, x)
        bounds.east = Math.max(bounds.east, x)
        bounds.south = Math.min(bounds.south, ring[i + 1])
        bounds.north = Math.max(bounds.north, ring[i + 1])
      }
    }
    return bounds
  }
  const plain = measure((x) => x)
  if (plain.east - plain.west <= 180) return plain
  // Probably split by the 180° meridian, like the Aleutian Islands: measure across it instead.
  const across = measure((x) => (x < 0 ? x + 360 : x))
  return across.east - across.west < plain.east - plain.west ? across : plain
}

/** The land a country or state covers, or undefined for the few places without an outline. */
export async function regionArea(place: CountryPlace | StatePlace): Promise<RegionArea | undefined> {
  const { indexed, outline } = await preloadRegions()
  const shapes = indexed
    .filter(({ region }) => (place.kind === 'country' ? region.countryId : region.stateId) === place.id)
    .map(({ shape }) => shape)
  if (!shapes.length) return undefined
  return { polygons: shapes.flatMap((shape) => shape.polygons), outline: outline(shapes).flatMap(withoutMapEdges) }
}

/**
 * Cuts out the stretches that only exist because a flat map has edges: along the 180° meridian,
 * where Russia and Fiji are split in two, and around the South Pole. Simplified outlines can stop
 * a few hundredths of a degree short of the meridian.
 */
export function withoutMapEdges(line: number[]): number[][] {
  const pieces: number[][] = []
  let piece = line.slice(0, 2)
  for (let i = 2; i < line.length; i += 2) {
    const [fromX, fromY, x, y] = line.slice(i - 2, i + 2)
    const alongEdge = (Math.abs(fromX) > 179.97 && Math.abs(x) > 179.97) || (fromY < -89.9 && y < -89.9)
    if (alongEdge) {
      if (piece.length > 2) pieces.push(piece)
      piece = []
    }
    piece.push(x, y)
  }
  if (piece.length > 2) pieces.push(piece)
  return pieces
}

/** The country and state/province at a longitude/latitude, or undefined over the sea. */
export async function regionAt(longitude: number, latitude: number): Promise<Region | undefined> {
  const { indexed } = await preloadRegions()
  // Some outlines overlap a smaller one inside them (Rome's region covers Vatican City), so the
  // smallest match wins.
  let best: IndexedShape | undefined
  let bestArea = Infinity
  for (const shape of indexed) {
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
