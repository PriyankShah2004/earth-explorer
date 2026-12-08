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
import { STATES_MAX_HEIGHT } from './borders'

/** Labels longer than this many characters are shortened with an ellipsis. */
const MAX_LABEL_LENGTH = 20

/**
 * Turns Natural Earth's label zoom level into the farthest camera distance (meters) at which
 * the label shows. Each level halves the distance, so smaller places appear as you zoom in.
 */
const LABEL_DISTANCE_SCALE = 2.4e8
const maxDistance = (place: Place) => {
  const distance = LABEL_DISTANCE_SCALE / 2 ** place.minLabel
  // State labels never show before state borders do.
  return place.kind === 'state' ? Math.min(distance, STATES_MAX_HEIGHT) : distance
}

/**
 * No country names above this camera height (meters), so the fully zoomed-out globe stays
 * clean. The home view is about 20,000 km up; names appear after zooming in about halfway.
 */
const COUNTRY_LABELS_MAX_HEIGHT = 10_000_000

const STYLES = {
  country: { font: '600 15px system-ui, sans-serif', size: 15, color: Color.WHITE },
  state: { font: '13px system-ui, sans-serif', size: 13, color: Color.fromCssColorString('#e4e8ef') },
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
  const labelsById = new Map<string, Label>()
  let selected: { label: Label; color: Color } | undefined

  // Label sizes on screen, measured once per label for collision checks.
  const sizes = new Map<Label, { width: number; height: number }>()
  const measure = document.createElement('canvas').getContext('2d')!

  /**
   * Decides which labels to show, each time the camera moves:
   * - no country names until the camera is below COUNTRY_LABELS_MAX_HEIGHT,
   * - only labels within their zoom range (smaller places need you to zoom in further),
   * - not on the far side of the Earth (depth testing is off so labels draw over terrain),
   * - and not overlapping a more important label: the selected place first, then countries
   *   before states, then larger places (lower Natural Earth label level) first.
   */
  let lastCameraPosition: Cartesian3 | undefined
  const updateVisibility = (force = false) => {
    const cameraPosition = viewer.camera.positionWC
    if (!force && lastCameraPosition && Cartesian3.equalsEpsilon(cameraPosition, lastCameraPosition, 0, 1)) return
    lastCameraPosition = Cartesian3.clone(cameraPosition, lastCameraPosition)

    const occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, cameraPosition)
    const countriesAllowed = viewer.camera.positionCartographic.height <= COUNTRY_LABELS_MAX_HEIGHT
    const { clientWidth, clientHeight } = scene.canvas
    const candidates: { label: Label; place: Place; x: number; y: number; width: number; height: number }[] = []

    for (let i = 0; i < labels.length; i++) {
      const label = labels.get(i)
      const place = label.id as Place
      label.show = false
      if (place.kind === 'country' && !countriesAllowed) continue
      if (Cartesian3.distance(cameraPosition, label.position) > maxDistance(place)) continue
      if (!occluder.isPointVisible(label.position)) continue
      const screen = SceneTransforms.worldToWindowCoordinates(scene, label.position, scratchWindow)
      if (!screen || screen.x < -100 || screen.y < -50 || screen.x > clientWidth + 100 || screen.y > clientHeight + 50) {
        continue
      }
      let size = sizes.get(label)
      if (!size) {
        measure.font = label.font
        size = { width: measure.measureText(label.text).width + 8, height: STYLES[place.kind].size + 6 }
        sizes.set(label, size)
      }
      candidates.push({ label, place, x: screen.x, y: screen.y, ...size })
    }

    const rank = (c: (typeof candidates)[number]) =>
      (c.label === selected?.label ? -100 : 0) + (c.place.kind === 'country' ? 0 : 50) + c.place.minLabel
    candidates.sort((a, b) => rank(a) - rank(b))

    const placed: { x0: number; x1: number; y0: number; y1: number }[] = []
    for (const c of candidates) {
      const box = { x0: c.x - c.width / 2, x1: c.x + c.width / 2, y0: c.y - c.height / 2, y1: c.y + c.height / 2 }
      if (placed.some((p) => box.x0 < p.x1 && p.x0 < box.x1 && box.y0 < p.y1 && p.y0 < box.y1)) continue
      placed.push(box)
      c.label.show = true
    }
  }

  const addLabels = (places: Place[]) => {
    if (viewer.isDestroyed()) return
    for (const place of places) {
      const style = STYLES[place.kind]
      const label = labels.add({
        id: place,
        position: Cartesian3.fromDegrees(place.longitude, place.latitude),
        text: truncateLabel(place.name),
        font: style.font,
        fillColor: style.color,
        outlineColor: Color.BLACK.withAlpha(0.85),
        outlineWidth: 3,
        style: LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: HorizontalOrigin.CENTER,
        verticalOrigin: VerticalOrigin.CENTER,
        // Always draw on top of the terrain; labels on the far side are hidden in updateVisibility.
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      })
      labelsById.set(`${place.kind}:${place.id}`, label)
    }
    updateVisibility(true)
    scene.requestRender()
  }

  loadCountries()
    .then(addLabels)
    .catch((error) => console.error('Could not load country names', error))

  // The states file is larger, so fetch it the first time the camera is close enough to need it.
  let statesRequested = false
  const loadStatesWhenClose = () => {
    if (statesRequested || viewer.camera.positionCartographic.height > STATES_MAX_HEIGHT) return
    statesRequested = true
    loadStates()
      .then(addLabels)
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
      if (selected) selected.label.fillColor = selected.color
      selected = undefined
      const label = place && labelsById.get(`${place.kind}:${place.id}`)
      if (label) {
        selected = { label, color: label.fillColor.clone() }
        label.fillColor = SELECTED_COLOR
      }
      updateVisibility(true)
      scene.requestRender()
    },
    destroy() {
      handler.destroy()
    },
  }
}
