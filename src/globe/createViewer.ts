import {
  CameraEventType,
  Math as CesiumMath,
  ImageryLayer,
  KeyboardEventModifier,
  Terrain,
  Viewer,
} from 'cesium'

/** Closest the camera may get to the ground: city-scale, never street-level. */
const MIN_ZOOM_METERS = 1_500
/** Farthest the camera may go: the whole Earth comfortably in view. */
const MAX_ZOOM_METERS = 40_000_000

/**
 * Creates the Cesium Viewer with this project's fixed globe rules
 * (no tilt, always lit, zoom limits).
 */
export function createViewer(container: HTMLElement): Viewer {
  const viewer = new Viewer(container, {
    // Realistic satellite imagery and world terrain, both from Cesium ion.
    baseLayer: ImageryLayer.fromWorldImagery({}),
    terrain: Terrain.fromWorldTerrain(),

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
  // Browsers report a trackpad pinch as a Ctrl + wheel event, which Cesium ignores by default.
  controls.zoomEventTypes = [
    CameraEventType.WHEEL,
    CameraEventType.PINCH,
    CameraEventType.RIGHT_DRAG,
    { eventType: CameraEventType.WHEEL, modifier: KeyboardEventModifier.CTRL },
  ]
  controls.minimumZoomDistance = MIN_ZOOM_METERS
  controls.maximumZoomDistance = MAX_ZOOM_METERS
  lockCameraStraightDown(viewer)

  return viewer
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
