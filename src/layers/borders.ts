import { Color, GeoJsonDataSource, PolylineDashMaterialProperty, Viewer } from 'cesium'

const CREDIT = 'Borders: Natural Earth'

/** Below this camera height (meters), state/province borders are shown. */
const STATES_MAX_HEIGHT = 3_000_000

const COUNTRY_STYLE = { color: Color.fromCssColorString('#ffe9a8').withAlpha(0.9), width: 1.6 }
const STATE_STYLE = { color: Color.WHITE.withAlpha(0.45), width: 1 }

/**
 * Draws country borders, and state/province borders once the camera is close enough.
 * Lines are clamped to the terrain so mountains never hide them.
 */
export async function addBorders(viewer: Viewer) {
  const countries = await loadLines('data/countries.json', COUNTRY_STYLE)
  if (viewer.isDestroyed()) return
  styleDisputed(countries)
  await viewer.dataSources.add(countries)

  // The states file is large, so only fetch it the first time it is needed.
  let states: GeoJsonDataSource | undefined
  let loadingStates = false

  const update = async () => {
    const show = viewer.camera.positionCartographic.height < STATES_MAX_HEIGHT
    if (states) {
      if (states.show !== show) {
        states.show = show
        viewer.scene.requestRender()
      }
      return
    }
    if (!show || loadingStates) return
    loadingStates = true
    const loaded = await loadLines('data/states.json', STATE_STYLE)
    if (viewer.isDestroyed()) return
    states = loaded
    await viewer.dataSources.add(states)
    update()
  }

  viewer.camera.percentageChanged = 0.05
  viewer.camera.changed.addEventListener(update)
  update()
}

function loadLines(url: string, style: { color: Color; width: number }) {
  return GeoJsonDataSource.load(url, {
    stroke: style.color,
    strokeWidth: style.width,
    clampToGround: true,
    credit: CREDIT,
  })
}

/** Disputed borders, lines of control and indefinite frontiers are drawn dashed. */
function styleDisputed(source: GeoJsonDataSource) {
  for (const entity of source.entities.values) {
    if (!entity.polyline || !entity.properties?.disputed?.getValue()) continue
    entity.polyline.material = new PolylineDashMaterialProperty({
      color: COUNTRY_STYLE.color,
      gapColor: Color.TRANSPARENT,
      dashLength: 12,
    })
  }
}
