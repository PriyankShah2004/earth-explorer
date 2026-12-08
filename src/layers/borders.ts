import {
  ArcType,
  BoundingSphere,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  ComponentDatatype,
  Credit,
  Geometry,
  GeometryAttribute,
  type GeometryAttributes,
  GeometryInstance,
  Material,
  PerInstanceColorAppearance,
  Primitive,
  PrimitiveType,
  PolylineColorAppearance,
  PolylineGeometry,
  PolylineMaterialAppearance,
  Viewer,
} from 'cesium'
import { loadBorderLines, type BorderLine } from './topojson'

/** Below this camera height (meters), state/province borders and labels are shown. */
export const STATES_MAX_HEIGHT = 3_000_000
/** Start loading state data a little before it's needed, so it's ready when you get there. */
export const STATES_PRELOAD_HEIGHT = 2 * STATES_MAX_HEIGHT

const COUNTRY_COLOR = Color.fromCssColorString('#ffe9a8').withAlpha(0.9)
const COUNTRY_WIDTH = 1.6
const STATE_COLOR = Color.WHITE.withAlpha(0.45)

/** Longest straight piece (degrees) when drawing state lines; longer ones are subdivided. */
const MAX_SEGMENT_DEGREES = 0.5

/**
 * Draws country borders, and state/province borders once the camera is close enough.
 *
 * Lines are plain polylines at sea level, not clamped to terrain: Cesium's ground-clamped lines
 * dropped whole sections (e.g. the Rio Grande stretch of the US–Mexico border). They still draw
 * over mountains because the globe does not depth-test against terrain (Cesium's default).
 */
export async function addBorders(viewer: Viewer) {
  const { scene } = viewer
  viewer.creditDisplay.addStaticCredit(new Credit('Borders and place names: Natural Earth'))

  const countryLines = await loadBorderLines('data/countries.json')
  if (viewer.isDestroyed()) return
  for (const primitive of countryPrimitives(countryLines)) scene.primitives.add(primitive)
  scene.requestRender()

  let states: Primitive | undefined
  let statesRequested = false
  const update = () => {
    const height = viewer.camera.positionCartographic.height
    if (states) {
      const show = height < STATES_MAX_HEIGHT
      if (states.show !== show) {
        states.show = show
        scene.requestRender()
      }
      return
    }
    if (statesRequested || height > STATES_PRELOAD_HEIGHT) return
    statesRequested = true
    loadBorderLines('data/states.json')
      .then((lines) => {
        if (viewer.isDestroyed()) return
        states = scene.primitives.add(statePrimitive(lines)) as Primitive
        update()
      })
      .catch((error) => console.error('Could not load state borders', error))
  }

  viewer.camera.percentageChanged = 0.05
  viewer.camera.changed.addEventListener(update)
  update()
}

/**
 * Country borders: a few hundred wide polylines in two batches (solid, and dashed for disputed
 * borders, lines of control and indefinite frontiers). Built in Cesium's web workers.
 */
function countryPrimitives(lines: BorderLine[]): Primitive[] {
  const instances = (disputed: boolean, vertexFormat: typeof PolylineColorAppearance.VERTEX_FORMAT) =>
    lines
      .filter((line) => line.disputed === disputed && line.coordinates.length >= 4)
      .map(
        (line) =>
          new GeometryInstance({
            geometry: new PolylineGeometry({
              positions: Cartesian3.fromDegreesArray(line.coordinates),
              width: COUNTRY_WIDTH,
              // Follow lines of latitude, e.g. the 49th parallel between the US and Canada.
              arcType: ArcType.RHUMB,
              vertexFormat,
            }),
            attributes: { color: ColorGeometryInstanceAttribute.fromColor(COUNTRY_COLOR) },
          }),
      )

  return [
    new Primitive({
      geometryInstances: instances(false, PolylineColorAppearance.VERTEX_FORMAT),
      appearance: new PolylineColorAppearance({ translucent: true }),
    }),
    new Primitive({
      geometryInstances: instances(true, PolylineMaterialAppearance.VERTEX_FORMAT),
      appearance: new PolylineMaterialAppearance({
        material: Material.fromType('PolylineDash', {
          color: COUNTRY_COLOR,
          gapColor: Color.TRANSPARENT,
          dashLength: 12,
        }),
        translucent: true,
      }),
    }),
  ]
}

/**
 * State borders: thin 1-pixel lines, all in a single geometry drawn in one call. Thousands of
 * separate polylines are what made zooming in to state level stall.
 */
function statePrimitive(lines: BorderLine[]): Primitive {
  const positions: number[] = []
  const indices: number[] = []
  const scratch = new Cartesian3()

  for (const { coordinates } of lines) {
    const points = densify(coordinates)
    const first = positions.length / 3
    for (let i = 0; i < points.length; i += 2) {
      Cartesian3.fromDegrees(points[i], points[i + 1], 0, undefined, scratch)
      positions.push(scratch.x, scratch.y, scratch.z)
    }
    for (let i = 1; i < points.length / 2; i++) indices.push(first + i - 1, first + i)
  }

  const positionArray = new Float64Array(positions)
  const geometry = new Geometry({
    attributes: {
      position: new GeometryAttribute({
        componentDatatype: ComponentDatatype.DOUBLE,
        componentsPerAttribute: 3,
        values: positionArray,
      }),
      // Cesium's typings list every possible attribute as required; only position is needed here.
    } as unknown as GeometryAttributes,
    indices: new Uint32Array(indices),
    primitiveType: PrimitiveType.LINES,
    boundingSphere: BoundingSphere.fromVertices(positions),
  })

  return new Primitive({
    geometryInstances: new GeometryInstance({
      geometry,
      attributes: { color: ColorGeometryInstanceAttribute.fromColor(STATE_COLOR) },
    }),
    appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
    asynchronous: false,
  })
}

/** Adds points along long straight segments so lines follow the curve of the Earth. */
function densify(coordinates: number[]): number[] {
  const out = [coordinates[0], coordinates[1]]
  for (let i = 2; i < coordinates.length; i += 2) {
    const [lon0, lat0, lon1, lat1] = [coordinates[i - 2], coordinates[i - 1], coordinates[i], coordinates[i + 1]]
    const steps = Math.ceil(Math.max(Math.abs(lon1 - lon0), Math.abs(lat1 - lat0)) / MAX_SEGMENT_DEGREES)
    for (let s = 1; s <= steps; s++) out.push(lon0 + ((lon1 - lon0) * s) / steps, lat0 + ((lat1 - lat0) * s) / steps)
  }
  return out
}
