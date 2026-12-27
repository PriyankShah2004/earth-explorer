import {
  ArcType,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
  PolylineColorAppearance,
  PolylineGeometry,
  Primitive,
  PrimitiveCollection,
  type Viewer,
} from 'cesium'
import { areaOf } from '../places/areas'
import type { Place } from '../places/places'
import { boundsOf, type RegionArea } from '../places/regions'
import { simplifyLine } from './simplify'

/** The yellow of the selected place's name. */
const YELLOW = Color.fromCssColorString('#ffd75e')
/** Light enough that the satellite imagery still reads clearly. */
const FILL_COLOR = YELLOW.withAlpha(0.2)
/**
 * Close in, the tint would cover the whole screen, so only the edge stays: below this camera height
 * (meters), or for a small place such as a park, below about half its own size.
 */
const FILL_MIN_HEIGHT = 400_000
const METERS_PER_DEGREE = 111_320
function fillMinHeight({ polygons }: RegionArea): number {
  const { south, north, west, east } = boundsOf(polygons.map(([outer]) => outer))
  const narrowing = Math.cos((((south + north) / 2) * Math.PI) / 180)
  const size = Math.max(north - south, (east - west) * narrowing) * METERS_PER_DEGREE
  return Math.min(FILL_MIN_HEIGHT, size / 2)
}
/** The edge is a bright line with a soft, wide glow around it. */
const EDGE = { width: 2.5, color: YELLOW }
const GLOW = { width: 9, color: YELLOW.withAlpha(0.25) }
/**
 * Above this camera height (meters) the edge is drawn thin and without its glow: from far away,
 * the fjords and islands of Canada or Russia are so close together that a wide edge fills them in.
 */
const FAR_HEIGHT = 4_000_000
const FAR_EDGE = { width: 1.5, color: YELLOW.withAlpha(0.9) }

/**
 * How a river or trail is drawn, by camera height (meters). From far away its bends are so close
 * together that they would clump into a wide smear, so the line gets simpler (`detail`, in degrees:
 * two or three screen pixels) and thinner.
 */
const COURSE_LEVELS = [
  { from: 0, to: 250_000, detail: 0, width: 3.5, glow: 12 },
  { from: 250_000, to: 1_500_000, detail: 0.01, width: 3, glow: 9 },
  { from: 1_500_000, to: 4_000_000, detail: 0.05, width: 2.5, glow: 7 },
  { from: 4_000_000, to: Infinity, detail: 0.12, width: 2, glow: 6 },
]

/** A drawn part, with the camera heights (meters) it shows at. */
interface Part {
  primitive: Primitive
  from: number
  to: number
}

export interface Highlight {
  /** Highlights a place that has an outline, or clears the highlight with `null`. */
  show(place: Place | null): void
  destroy(): void
}

/** Lights up the open place: its land with a faint tint inside a glowing edge, or its course if it's a river or trail. */
export function addHighlight(viewer: Viewer): Highlight {
  const { scene } = viewer
  const layer = scene.primitives.add(new PrimitiveCollection()) as PrimitiveCollection
  let current: Place | null = null
  let parts: Part[] = []

  const update = () => {
    const { height } = viewer.camera.positionCartographic
    for (const { primitive, from, to } of parts) {
      const show = height >= from && height < to
      if (primitive.show === show) continue
      primitive.show = show
      scene.requestRender()
    }
  }
  viewer.camera.changed.addEventListener(update)

  const draw = async (place: Place) => {
    const area = await areaOf(place)
    const outdated = () => current !== place || viewer.isDestroyed()
    if (!area || outdated()) return
    parts = area.polygons.length ? landParts(area) : courseParts(area)
    const primitives = parts.map(({ primitive }) => primitive)
    for (const primitive of primitives) layer.add(primitive)
    update()
    // The shapes are built in web workers and the globe only redraws on request, so keep asking.
    while (!outdated() && !primitives.every((primitive) => primitive.ready)) {
      scene.requestRender()
      await new Promise((resolve) => setTimeout(resolve, 16))
    }
    if (!outdated()) scene.requestRender()
  }

  return {
    show(place) {
      if (place === current) return
      current = place
      layer.removeAll()
      parts = []
      scene.requestRender()
      if (place) draw(place).catch((error) => console.error('Could not highlight the place', error))
    },
    destroy() {
      current = null
    },
  }
}

function landParts(area: RegionArea): Part[] {
  return [
    { primitive: fill(area), from: fillMinHeight(area), to: Infinity },
    { primitive: edgeLine(area.outline, GLOW), from: 0, to: FAR_HEIGHT },
    { primitive: edgeLine(area.outline, EDGE), from: 0, to: FAR_HEIGHT },
    { primitive: edgeLine(area.outline, FAR_EDGE), from: FAR_HEIGHT, to: Infinity },
  ]
}

/** The simpler line, as a list that is empty if nothing is left to see. */
function simplified(line: number[], detail: number): number[][] {
  const simpler = simplifyLine(line, detail)
  return simpler ? [simpler] : []
}

function courseParts({ outline }: RegionArea): Part[] {
  return COURSE_LEVELS.flatMap(({ from, to, detail, width, glow }) => {
    const lines = detail ? outline.flatMap((line) => simplified(line, detail)) : outline
    // A river too short to see from this high.
    if (!lines.length) return []
    return [
      { primitive: edgeLine(lines, { width: glow, color: GLOW.color }), from, to },
      { primitive: edgeLine(lines, { width, color: YELLOW }), from, to },
    ]
  })
}

function fill({ polygons }: RegionArea): Primitive {
  return new Primitive({
    geometryInstances: polygons.filter(([outer]) => !reachesPole(outer)).map(
      ([outer, ...holes]) =>
        new GeometryInstance({
          geometry: new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(
              Cartesian3.fromDegreesArray(outer),
              holes.map((hole) => new PolygonHierarchy(Cartesian3.fromDegreesArray(hole))),
            ),
            // Same path between points as the edge, so the two line up.
            arcType: ArcType.RHUMB,
            vertexFormat: PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
          }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(FILL_COLOR) },
        }),
    ),
    appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
    allowPicking: false,
  })
}

/** Whether a ring runs along the South Pole. Cesium can't fill that shape, so Antarctica gets only an edge. */
function reachesPole(ring: number[]): boolean {
  return ring.some((value, i) => i % 2 === 1 && value < -89.9)
}

function edgeLine(lines: number[][], { width, color }: { width: number; color: Color }): Primitive {
  return new Primitive({
    geometryInstances: lines.map(
      (line) =>
        new GeometryInstance({
          geometry: new PolylineGeometry({
            positions: Cartesian3.fromDegreesArray(line),
            width,
            arcType: ArcType.RHUMB,
            vertexFormat: PolylineColorAppearance.VERTEX_FORMAT,
          }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(color) },
        }),
    ),
    appearance: new PolylineColorAppearance({ translucent: true }),
    allowPicking: false,
  })
}
