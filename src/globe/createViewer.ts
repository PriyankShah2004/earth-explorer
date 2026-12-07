import { Math as CesiumMath, ImageryLayer, Terrain, Viewer } from 'cesium'

/** Closest the camera may get to the ground: city-scale, never street-level. */
const MIN_ZOOM_METERS = 1_500
/** Farthest the camera may go: the whole Earth comfortably in view. */
const MAX_ZOOM_METERS = 40_000_000

/** Whether the globe is still loading its first view, showing it, or failed to load. */
export type GlobeStatus = 'loading' | 'ready' | 'error'

/**
 * Creates the Cesium Viewer with this project's fixed globe rules
 * (no tilt, always lit, zoom limits). `onStatusChange` reports when the first
 * view has finished loading, or that imagery or terrain could not be loaded.
 */
export function createViewer(container: HTMLElement, onStatusChange: (status: GlobeStatus) => void): Viewer {
  // Realistic satellite imagery and world terrain, both from Cesium ion.
  const baseLayer = ImageryLayer.fromWorldImagery({})
  const terrain = Terrain.fromWorldTerrain()

  const viewer = new Viewer(container, {
    baseLayer,
    terrain,

    // A 3D globe only: no 2D/Columbus modes.
    scene3DOnly: true,

    // Strip Cesium's default widgets. The credits/attribution area stays (required by Cesium ion).
    animation: false,
    timeline: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,

    // Only redraw when something changes (camera moves, tiles load): saves battery and GPU.
    requestRenderMode: true,
    maximumRenderTimeChange: Infinity,
  })

  const { scene } = viewer

  // Always lit: no sun-based shading, no night side, no visible sun.
  scene.globe.enableLighting = false
  scene.globe.dynamicAtmosphereLighting = false
  if (scene.sun) scene.sun.show = false
  if (scene.moon) scene.moon.show = false

  // Camera: spin and zoom only. No tilting, no free-look.
  const controls = scene.screenSpaceCameraController
  controls.enableTilt = false
  controls.enableLook = false
  controls.tiltEventTypes = []
  controls.lookEventTypes = []
  controls.minimumZoomDistance = MIN_ZOOM_METERS
  controls.maximumZoomDistance = MAX_ZOOM_METERS
  lockCameraStraightDown(viewer)
  enableTrackpadPinchZoom(viewer)
  reportLoadStatus(viewer, baseLayer, terrain, onStatusChange)

  return viewer
}

/**
 * The globe counts as ready once terrain is available and the first screenful of tiles has
 * loaded. A failure to reach Cesium ion (bad token, offline) is reported as an error instead.
 */
function reportLoadStatus(
  viewer: Viewer,
  baseLayer: ImageryLayer,
  terrain: Terrain,
  onStatusChange: (status: GlobeStatus) => void,
) {
  let status: GlobeStatus = 'loading'
  const setStatus = (next: GlobeStatus) => {
    if (status !== 'loading') return
    status = next
    onStatusChange(next)
  }

  const fail = (what: string) => (error: unknown) => {
    console.error(`Could not load ${what}`, error)
    setStatus('error')
  }
  baseLayer.errorEvent.addEventListener(fail('satellite imagery'))
  terrain.errorEvent.addEventListener(fail('terrain'))

  let terrainReady = false
  terrain.readyEvent.addEventListener(() => {
    terrainReady = true
  })
  const { globe } = viewer.scene
  const removeListener = globe.tileLoadProgressEvent.addEventListener((tilesPending: number) => {
    if (!terrainReady || tilesPending > 0 || !globe.tilesLoaded) return
    removeListener()
    setStatus('ready')
  })
}

/** How much faster a trackpad pinch zooms than its raw wheel distance would. */
const PINCH_ZOOM_SPEED = 10

/**
 * Browsers report a trackpad pinch as Ctrl + wheel events with very small distances, which Cesium
 * ignores (and the browser would otherwise treat as page zoom). Catch them before Cesium sees them
 * and pass them on as ordinary, scaled-up wheel events so a pinch zooms the globe at a natural speed.
 */
function enableTrackpadPinchZoom(viewer: Viewer) {
  const canvas = viewer.scene.canvas
  const container = viewer.container as HTMLElement
  container.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      event.stopPropagation()
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: event.clientX,
          clientY: event.clientY,
          deltaMode: event.deltaMode,
          deltaY: event.deltaY * PINCH_ZOOM_SPEED,
        }),
      )
    },
    { capture: true, passive: false },
  )
}

const STRAIGHT_DOWN = -CesiumMath.PI_OVER_TWO
/** Allowed drift from straight down before correcting (about 0.06°). */
const PITCH_TOLERANCE = 1e-3

/**
 * Backstop for the no-tilt rule. Some inputs (trackpad and touch gestures, zooming near the
 * surface) can still change the camera's pitch even with tilt disabled, so before every frame
 * we put the camera back to looking straight down, keeping its position and heading.
 */
function lockCameraStraightDown(viewer: Viewer) {
  const { scene } = viewer
  scene.preRender.addEventListener(() => {
    const { camera } = scene
    if (Math.abs(camera.pitch - STRAIGHT_DOWN) < PITCH_TOLERANCE && Math.abs(camera.roll) < PITCH_TOLERANCE) return
    camera.setView({
      destination: camera.positionWC.clone(),
      orientation: { heading: camera.heading, pitch: STRAIGHT_DOWN, roll: 0 },
    })
  })
}
