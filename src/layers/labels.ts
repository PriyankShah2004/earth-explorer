import {
  Cartesian2,
  Cartesian3,
  Color,
  defined,
  Ellipsoid,
  EllipsoidalOccluder,
  HorizontalOrigin,
  Label,
  LabelCollection,
  LabelStyle,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  SceneTransforms,
  VerticalOrigin,
  Viewer,
} from 'cesium'
import { loadCountries, loadStates, type Place } from '../places/places'
import { STATES_MAX_HEIGHT, STATES_PRELOAD_HEIGHT } from './borders'

/** Labels longer than this many characters are shortened with an ellipsis. */
const MAX_LABEL_LENGTH = 20

/**
 * Turns Natural Earth's label zoom level into the highest camera height (meters) at which the
 * label shows. Each level halves the height, so smaller places appear as you zoom in. Using camera
 * height (not distance to each label) means names across the whole screen appear together.
 */
const LABEL_HEIGHT_SCALE = 2.4e8
const maxHeight = (place: Place) => {
  const height = LABEL_HEIGHT_SCALE / 2 ** place.minLabel
  // State labels never show before state borders do.
  return place.kind === 'state' ? Math.min(height, STATES_MAX_HEIGHT) : height
}

/**
 * No country names above this camera height (meters), so the fully zoomed-out globe stays
 * clean. The home view is about 20,000 km up; names appear after zooming in about halfway.
 */
const COUNTRY_LABELS_MAX_HEIGHT = 10_000_000

/**
 * Label text is drawn at this multiple of its on-screen size and then scaled back down. Cesium
 * otherwise rasterizes glyphs at 1× CSS pixels, which looks thin and soft on standard-density
 * and fractionally scaled screens (common on Windows); the extra detail keeps it crisp everywhere.
 */
const LABEL_RENDER_SCALE = 2
/** Outline width in on-screen pixels: a dark halo keeps names readable over bright imagery. */
const OUTLINE_WIDTH = 3.5

const labelStyle = (weight: number, size: number, color: Color) => ({
  font: `${weight} ${size}px system-ui, "Segoe UI", sans-serif`,
  renderFont: `${weight} ${size * LABEL_RENDER_SCALE}px system-ui, "Segoe UI", sans-serif`,
  size,
  color,
})
const STYLES = {
  country: labelStyle(700, 17, Color.WHITE),
  state: labelStyle(600, 14, Color.fromCssColorString('#eef1f6')),
}
const scratchWindow = new Cartesian2()
const SELECTED_COLOR = Color.fromCssColorString('#ffd75e')

export function truncateLabel(name: string, max = MAX_LABEL_LENGTH) {
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name
}

export interface PlaceLabels {
  /** Highlights the selected place's label, or clears the highlight with `null`. */
  highlight(place: Place | null): void
  destroy(): void
}

/**
 * Draws country and state/province names. Clicking a label calls `onSelect` with its place;
 * clicking anywhere else calls it with `null`.
 */
export function addPlaceLabels(viewer: Viewer, onSelect: (place: Place | null) => void): PlaceLabels {
  const { scene } = viewer
  const labels = scene.primitives.add(new LabelCollection({ scene })) as LabelCollection

  // Every known place. Its Cesium label is only created the first time it could be shown:
  // creating all ~4,800 labels at once is what made zooming in to state level stall.
  interface Entry {
    place: Place
    position: Cartesian3
    label?: Label
    size?: { width: number; height: number }
  }
  const entries: Entry[] = []
  const entriesById = new Map<string, Entry>()
  const entryKey = (place: Place) => `${place.kind}:${place.id}`
  let selected: { entry: Entry; color: Color } | undefined
  const measure = document.createElement('canvas').getContext('2d')!

  const labelFor = (entry: Entry): Label => {
    if (entry.label) return entry.label
    const style = STYLES[entry.place.kind]
    const label = labels.add({
      id: entry.place,
      position: entry.position,
      text: truncateLabel(entry.place.name),
      font: style.renderFont,
      scale: 1 / LABEL_RENDER_SCALE,
      fillColor: selected?.entry === entry ? SELECTED_COLOR : style.color,
      outlineColor: Color.BLACK.withAlpha(0.9),
      outlineWidth: OUTLINE_WIDTH * LABEL_RENDER_SCALE,
      style: LabelStyle.FILL_AND_OUTLINE,
      horizontalOrigin: HorizontalOrigin.CENTER,
      verticalOrigin: VerticalOrigin.CENTER,
      show: false,
      // Always draw on top of the terrain; labels on the far side are hidden in updateVisibility.
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    })
    measure.font = style.font
    entry.label = label
    entry.size = { width: measure.measureText(label.text).width + 8, height: style.size + 6 }
    return label
  }

  /**
   * Decides which labels to show, each time the camera moves:
   * - no country names until the camera is below COUNTRY_LABELS_MAX_HEIGHT,
   * - only places within their zoom range (smaller places need you to zoom in further),
   * - not on the far side of the Earth (depth testing is off so labels draw over terrain),
   * - and not overlapping a more important label: the selected place first, then countries
   *   before states, then larger places (lower Natural Earth label level), then those nearer
   *   the middle of the screen.
   */
  let lastCameraPosition: Cartesian3 | undefined
  const updateVisibility = (force = false) => {
    const cameraPosition = viewer.camera.positionWC
    if (!force && lastCameraPosition && Cartesian3.equalsEpsilon(cameraPosition, lastCameraPosition, 0, 1)) return
    lastCameraPosition = Cartesian3.clone(cameraPosition, lastCameraPosition)

    const height = viewer.camera.positionCartographic.height
    const occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, cameraPosition)
    const { clientWidth, clientHeight } = scene.canvas
    const candidates: { entry: Entry; x: number; y: number; rank: number }[] = []

    for (const entry of entries) {
      if (entry.label) entry.label.show = false
      const { place } = entry
      if (place.kind === 'country' && height > COUNTRY_LABELS_MAX_HEIGHT) continue
      if (height > maxHeight(place)) continue
      if (!occluder.isPointVisible(entry.position)) continue
      const screen = SceneTransforms.worldToWindowCoordinates(scene, entry.position, scratchWindow)
      if (!screen || screen.x < -100 || screen.y < -50 || screen.x > clientWidth + 100 || screen.y > clientHeight + 50) {
        continue
      }
      const fromCenter = Math.hypot(screen.x - clientWidth / 2, screen.y - clientHeight / 2) / clientWidth
      const rank =
        (selected?.entry === entry ? -1000 : 0) + (place.kind === 'country' ? 0 : 100) + place.minLabel * 2 + fromCenter
      candidates.push({ entry, x: screen.x, y: screen.y, rank })
    }
    candidates.sort((a, b) => a.rank - b.rank)

    const placed: { x0: number; x1: number; y0: number; y1: number }[] = []
    for (const { entry, x, y } of candidates) {
      const label = labelFor(entry)
      const { width, height: boxHeight } = entry.size!
      const box = { x0: x - width / 2, x1: x + width / 2, y0: y - boxHeight / 2, y1: y + boxHeight / 2 }
      if (placed.some((p) => box.x0 < p.x1 && p.x0 < box.x1 && box.y0 < p.y1 && p.y0 < box.y1)) continue
      placed.push(box)
      label.show = true
    }
  }

  const addPlaces = (places: Place[]) => {
    if (viewer.isDestroyed()) return
    for (const place of places) {
      const entry = { place, position: Cartesian3.fromDegrees(place.longitude, place.latitude) }
      entries.push(entry)
      entriesById.set(entryKey(place), entry)
    }
    updateVisibility(true)
    scene.requestRender()
  }

  loadCountries()
    .then(addPlaces)
    .catch((error) => console.error('Could not load country names', error))

  // The states file is larger, so fetch it as the camera approaches state level.
  let statesRequested = false
  const loadStatesWhenClose = () => {
    if (statesRequested || viewer.camera.positionCartographic.height > STATES_PRELOAD_HEIGHT) return
    statesRequested = true
    loadStates()
      .then(addPlaces)
      .catch((error) => console.error('Could not load state names', error))
  }
  viewer.camera.changed.addEventListener(loadStatesWhenClose)
  loadStatesWhenClose()

  scene.preRender.addEventListener(() => updateVisibility())

  // Clicking and hovering.
  const handler = new ScreenSpaceEventHandler(scene.canvas)
  const pickPlace = (position: Cartesian2): Place | undefined => {
    const picked = scene.pick(position)
    return defined(picked) && picked.primitive instanceof Label ? (picked.id as Place) : undefined
  }
  handler.setInputAction((event: { position: Cartesian2 }) => {
    onSelect(pickPlace(event.position) ?? null)
  }, ScreenSpaceEventType.LEFT_CLICK)

  let hoverQueued = false
  handler.setInputAction((event: { endPosition: Cartesian2 }) => {
    if (hoverQueued) return
    hoverQueued = true
    requestAnimationFrame(() => {
      hoverQueued = false
      if (viewer.isDestroyed()) return
      scene.canvas.style.cursor = pickPlace(event.endPosition) ? 'pointer' : ''
    })
  }, ScreenSpaceEventType.MOUSE_MOVE)

  return {
    highlight(place) {
      if (viewer.isDestroyed()) return
      if (selected?.entry.label) selected.entry.label.fillColor = selected.color
      selected = undefined
      const entry = place && entriesById.get(entryKey(place))
      if (entry) {
        selected = { entry, color: STYLES[entry.place.kind].color }
        if (entry.label) entry.label.fillColor = SELECTED_COLOR
      }
      updateVisibility(true)
      scene.requestRender()
    },
    destroy() {
      handler.destroy()
    },
  }
}
