/**
 * Minimal TopoJSON reader for the line files made by scripts/build-borders.mjs.
 * Returns each border as one long polyline: TopoJSON splits lines into many small arcs wherever
 * lines meet, and drawing ~45,000 arcs separately is what made the state borders slow to appear.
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
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`)
  return decodeLines((await response.json()) as Topology)
}

type Point = [number, number]

function decodeLines(topology: Topology): BorderLine[] {
  const [scaleX, scaleY] = topology.transform.scale
  const [translateX, translateY] = topology.transform.translate

  // Arcs are delta-encoded integers; turn them into absolute integer points.
  const arcs: Point[][] = topology.arcs.map((arc) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]) => [(x += dx), (y += dy)] as Point)
  })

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
