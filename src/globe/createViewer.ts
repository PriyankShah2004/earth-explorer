import { ImageryLayer, Terrain, Viewer } from 'cesium'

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
  controls.minimumZoomDistance = MIN_ZOOM_METERS
  controls.maximumZoomDistance = MAX_ZOOM_METERS

  return viewer
}
