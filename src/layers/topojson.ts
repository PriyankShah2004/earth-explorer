import { fetchJson } from '../fetchJson'

/**
 * Minimal TopoJSON reader for the files made by scripts/build-borders.mjs and build-places.mjs.
 * Border files come back with each border as one long polyline: TopoJSON splits lines into many
 * small arcs wherever lines meet, and drawing ~45,000 arcs separately is what made the state borders slow to appear.
 */

interface Topology {
  transform: { scale: [number, number]; translate: [number, number] }
  arcs: [number, number][][]
  objects: Record<string, { geometries: TopoGeometry[] }>
}

type TopoGeometry =
  | { type: 'LineString'; arcs: number[]; properties?: Record<string, unknown> }
  | { type: 'MultiLineString'; arcs: number[][]; properties?: Record<string, unknown> }
  | { type: null; properties?: Record<string, unknown> }

export interface BorderLine {
  /** Flat [longitude, latitude, longitude, latitude, …] in degrees. */
  coordinates: number[]
  disputed: boolean
}

export async function loadBorderLines(url: string): Promise<BorderLine[]> {
  return decodeLines(await fetchJson<Topology>(url))
}

type Point = [number, number]

function decodeLines(topology: Topology): BorderLine[] {
  const [scaleX, scaleY] = topology.transform.scale
  const [translateX, translateY] = topology.transform.translate

  const arcs = topology.arcs.map(absolutePoints)

  // Group arc ids by whether their line is disputed; each arc is stored once in the topology.
  const groups = { normal: new Set<number>(), disputed: new Set<number>() }
  for (const object of Object.values(topology.objects)) {
    for (const geometry of object.geometries) {
      if (geometry.type === null) continue
      const group = geometry.properties?.disputed ? groups.disputed : groups.normal
      const parts = geometry.type === 'LineString' ? [geometry.arcs] : geometry.arcs
      for (const part of parts) for (const arc of part) group.add(arc < 0 ? ~arc : arc)
    }
  }
  for (const id of groups.disputed) groups.normal.delete(id)

  const toBorderLine = (points: Point[], disputed: boolean): BorderLine => ({
    coordinates: points.flatMap(([x, y]) => [x * scaleX + translateX, y * scaleY + translateY]),
    disputed,
  })
  return [
    ...chainArcs([...groups.normal], arcs).map((points) => toBorderLine(points, false)),
    ...chainArcs([...groups.disputed], arcs).map((points) => toBorderLine(points, true)),
  ]
}

/** Joins arcs end to end wherever exactly two of them meet, so each border becomes one polyline. */
function chainArcs(ids: number[], arcs: Point[][]): Point[][] {
  const key = ([x, y]: Point) => x * 4_000_000 + y
  const touching = new Map<number, number[]>()
  for (const id of ids) {
    const arc = arcs[id]
    for (const end of [arc[0], arc[arc.length - 1]]) {
      const k = key(end)
      const list = touching.get(k)
      if (list) list.push(id)
      else touching.set(k, [id])
    }
  }

  const used = new Set<number>()
  // Finds the one unused arc continuing from `point`, oriented to start there.
  const next = (point: Point): Point[] | undefined => {
    const candidates = touching.get(key(point))
    if (!candidates || candidates.length !== 2) return undefined
    const id = candidates.find((candidate) => !used.has(candidate))
    if (id === undefined) return undefined
    used.add(id)
    const arc = arcs[id]
    return key(arc[0]) === key(point) ? arc : [...arc].reverse()
  }

  const lines: Point[][] = []
  for (const id of ids) {
    if (used.has(id)) continue
    used.add(id)
    const forward: Point[] = [...arcs[id]]
    for (let arc = next(forward[forward.length - 1]); arc; arc = next(forward[forward.length - 1])) {
      for (let i = 1; i < arc.length; i++) forward.push(arc[i])
    }
    // Walk backwards from the start too, collecting points in reverse, then join once.
    const backward: Point[] = []
    for (let start = forward[0], arc = next(start); arc; start = arc[arc.length - 1], arc = next(start)) {
      for (let i = 1; i < arc.length; i++) backward.push(arc[i])
    }
    lines.push(backward.length ? [...backward.reverse(), ...forward] : forward)
  }
  return lines
}

/** A river or trail: its properties and its lines, as flat [lon, lat, lon, lat, …] lists. */
export interface LineShape {
  properties: Record<string, string>
  lines(): number[][]
}

/** Reads a TopoJSON file of lines, like public/data/river-lines.json. */
export async function loadLines(url: string): Promise<LineShape[]> {
  const topology = await fetchJson<Topology>(url)
  const [scaleX, scaleY] = topology.transform.scale
  const [translateX, translateY] = topology.transform.translate
  const arcs = topology.arcs.map(absolutePoints)
  return Object.values(topology.objects).flatMap(({ geometries }) =>
    geometries.flatMap((geometry) => {
      if (geometry.type === null) return []
      const ids = new Set([geometry.arcs].flat(2).map((id) => (id < 0 ? ~id : id)))
      return {
        properties: geometry.properties as Record<string, string>,
        lines: () =>
          chainArcs([...ids], arcs).map((points) =>
            points.flatMap(([x, y]) => [x * scaleX + translateX, y * scaleY + translateY]),
          ),
      }
    }),
  )
}

/** A polygon feature: its properties and polygons, each an outer ring then any holes. */
export interface Shape {
  properties: Record<string, string>
  /** Rings are flat [lon, lat, lon, lat, …] lists. */
  polygons: number[][][]
  /** Which of the file's shared arcs the shape is made of. */
  arcs: number[]
}

export interface ShapeFile {
  shapes: Shape[]
  /** The outer edge of some shapes taken together: borders they share with each other are left out. */
  outline(shapes: Shape[]): number[][]
}

type TopoPolygon =
  | { type: 'Polygon'; arcs: number[][]; properties: Record<string, string> }
  | { type: 'MultiPolygon'; arcs: number[][][]; properties: Record<string, string> }
  | { type: null; properties: Record<string, string> }

/** Reads a TopoJSON file of polygons, like public/data/state-shapes.json. */
export async function loadShapes(url: string): Promise<ShapeFile> {
  const topology = await fetchJson<
    Omit<Topology, 'objects'> & { objects: Record<string, { geometries: TopoPolygon[] }> }
  >(url)
  const [scaleX, scaleY] = topology.transform.scale
  const [translateX, translateY] = topology.transform.translate

  const points = topology.arcs.map(absolutePoints)
  const toDegrees = (line: Point[]) => line.flatMap(([x, y]) => [x * scaleX + translateX, y * scaleY + translateY])
  const arcs = points.map(toDegrees)

  // A ring is its arcs joined end to end; a negative index (~i) means arc i reversed.
  const ring = (ids: number[]) => {
    const out: number[] = []
    for (const id of ids) {
      const arc = arcs[id < 0 ? ~id : id]
      const points = id < 0 ? reversePoints(arc) : arc
      // Each arc starts where the last one ended; skip the repeated point.
      for (let i = out.length ? 2 : 0; i < points.length; i++) out.push(points[i])
    }
    return out
  }

  const shapes: Shape[] = []
  for (const object of Object.values(topology.objects)) {
    for (const geometry of object.geometries) {
      if (geometry.type === null) continue
      const polygons = geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs
      shapes.push({
        properties: geometry.properties,
        polygons: polygons.map((polygon) => polygon.map(ring)),
        arcs: polygons.flat(2).map((id) => (id < 0 ? ~id : id)),
      })
    }
  }

  return {
    shapes,
    outline(shapes) {
      // Neighbours share the arc between them, so an arc used only once is on the outer edge.
      const uses = new Map<number, number>()
      for (const { arcs } of shapes) for (const id of arcs) uses.set(id, (uses.get(id) ?? 0) + 1)
      const outer = [...uses].filter(([, count]) => count === 1).map(([id]) => id)
      return chainArcs(outer, points).map(toDegrees)
    },
  }
}

/** Arcs are stored as steps from point to point; this turns one into absolute integer points. */
function absolutePoints(arc: [number, number][]): Point[] {
  let x = 0
  let y = 0
  return arc.map(([dx, dy]) => [(x += dx), (y += dy)])
}

function reversePoints(flat: number[]): number[] {
  const out = new Array<number>(flat.length)
  for (let i = 0, j = flat.length - 2; j >= 0; i += 2, j -= 2) {
    out[i] = flat[j]
    out[i + 1] = flat[j + 1]
  }
  return out
}
