import {
  ArcType,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  Credit,
  GeometryInstance,
  Material,
  Primitive,
  PolylineColorAppearance,
  PolylineGeometry,
  PolylineMaterialAppearance,
  Viewer,
} from 'cesium'
import { loadBorderLines, type BorderLine } from './topojson'

/** Below this camera height (meters), state/province borders and labels are shown. */
export const STATES_MAX_HEIGHT = 4_500_000
/** Start loading state data a little before it's needed, so it's ready when you get there. */
export const STATES_PRELOAD_HEIGHT = 2 * STATES_MAX_HEIGHT

const COUNTRY_COLOR = Color.fromCssColorString('#ffe9a8').withAlpha(0.9)
const COUNTRY_WIDTH = 1.6
const STATE_COLOR = Color.WHITE.withAlpha(0.6)
const STATE_WIDTH = 2

export interface Borders {
  /** Shows or hides state/province borders; country borders always show. Hidden lines stay loaded. */
  setStatesShown(shown: boolean): void
}

/**
 * Draws country borders, and state/province borders once the camera is close enough.
 *
 * Lines are plain polylines at sea level, not clamped to terrain: Cesium's ground-clamped lines
 * dropped whole sections (e.g. the Rio Grande stretch of the US–Mexico border). They still draw
 * over mountains because the globe does not depth-test against terrain (Cesium's default).
 */
export function addBorders(viewer: Viewer): Borders {
  const { scene } = viewer
  viewer.creditDisplay.addStaticCredit(new Credit('Borders and place names: Natural Earth'))
  // Required by OpenStreetMap's license (ODbL), with the link.
  viewer.creditDisplay.addStaticCredit(
    new Credit('Trails: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'),
  )

  /** Whether state borders are switched on at all. */
  let statesOn = true
  /** Whether the camera is close enough for state borders. */
  let statesInRange = false
  const states: Primitive[] = []
  const apply = () => {
    for (const primitive of states) primitive.show = statesOn && statesInRange
    scene.requestRender()
  }

  loadBorderLines('/data/countries.json')
    .then((lines) => {
      if (viewer.isDestroyed()) return
      for (const primitive of countryPrimitives(lines)) scene.primitives.add(primitive)
      scene.requestRender()
    })
    .catch((error) => console.error('Could not load borders', error))

  let statesRequested = false
  const update = () => {
    const height = viewer.camera.positionCartographic.height
    const inRange = height < STATES_MAX_HEIGHT
    if (inRange !== statesInRange) {
      statesInRange = inRange
      apply()
    }
    if (statesRequested || height > STATES_PRELOAD_HEIGHT) return
    statesRequested = true
    loadBorderLines('/data/states.json')
      .then(async (lines) => {
        // Add the lines in small batches, each one only after the previous batch is ready, so the
        // work of uploading them to the GPU is spread over many frames instead of one long pause.
        for (const chunk of chunkLines(lines)) {
          if (viewer.isDestroyed()) return
          const primitive = scene.primitives.add(statePrimitive(chunk)) as Primitive
          primitive.show = statesOn && statesInRange
          states.push(primitive)
          while (!primitive.ready) {
            if (viewer.isDestroyed()) return
            scene.requestRender()
            await new Promise((resolve) => setTimeout(resolve, 16))
          }
        }
        scene.requestRender()
      })
      .catch((error) => {
        console.error('Could not load state borders', error)
        // Nothing drawn yet: try again at the next camera move.
        if (!states.length) statesRequested = false
      })
  }

  viewer.camera.percentageChanged = 0.05
  viewer.camera.changed.addEventListener(update)
  update()

  return {
    setStatesShown(next) {
      if (next === statesOn || viewer.isDestroyed()) return
      statesOn = next
      apply()
    },
  }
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

/** About this many points go into each batch of state lines. */
const STATE_CHUNK_POINTS = 6_000

function* chunkLines(lines: BorderLine[]): Generator<BorderLine[]> {
  let chunk: BorderLine[] = []
  let points = 0
  for (const line of lines) {
    chunk.push(line)
    points += line.coordinates.length / 2
    if (points >= STATE_CHUNK_POINTS) {
      yield chunk
      chunk = []
      points = 0
    }
  }
  if (chunk.length) yield chunk
}

/**
 * State borders: a batch of wide polylines, built in Cesium's web workers so the main thread
 * stays free while zooming in. (WebGL's own 1-pixel lines can't be drawn any thicker: browsers
 * cap their width at 1, and Windows always does.)
 */
function statePrimitive(lines: BorderLine[]): Primitive {
  return new Primitive({
    geometryInstances: lines
      .filter((line) => line.coordinates.length >= 4)
      .map(
        (line) =>
          new GeometryInstance({
            geometry: new PolylineGeometry({
              positions: Cartesian3.fromDegreesArray(line.coordinates),
              width: STATE_WIDTH,
              // Many state lines follow lines of latitude (e.g. Colorado, the Dakotas).
              arcType: ArcType.RHUMB,
              vertexFormat: PolylineColorAppearance.VERTEX_FORMAT,
            }),
            attributes: { color: ColorGeometryInstanceAttribute.fromColor(STATE_COLOR) },
          }),
      ),
    appearance: new PolylineColorAppearance({ translucent: true }),
  })
}
