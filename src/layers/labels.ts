import {
  Cartesian2,
  Cartesian3,
  Ellipsoid,
  EllipsoidalOccluder,
  Math as CesiumMath,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  SceneTransforms,
  Viewer,
} from 'cesium'
import { loadCountries, loadStates, type Place } from '../places/places'
import { preloadRegions, regionAt } from '../places/regions'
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
 * Names are ordinary HTML text laid over the globe, not Cesium labels. Cesium rasterizes label
 * glyphs into a WebGL texture, which looks pixelated on standard-density and fractionally scaled
 * screens (common on Windows). Browser text gets the system's own font smoothing at any scale.
 */
const labelStyle = (weight: number, size: number) => ({
  font: `${weight} ${size}px system-ui, "Segoe UI", sans-serif`,
  size,
})
const STYLES = {
  country: labelStyle(600, 20),
  state: labelStyle(400, 16),
}
const scratchWindow = new Cartesian2()

function truncateLabel(name: string, max = MAX_LABEL_LENGTH) {
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name
}

export interface PlaceLabels {
  /** Highlights the selected place's label, or clears the highlight with `null`. */
  highlight(place: Place | null): void
  destroy(): void
}

/**
 * Draws country and state/province names. Clicking a label, or anywhere on land, calls `onSelect`
 * with that place and centers the view on it; clicking the sea or space calls it with `null`.
 */
export function addPlaceLabels(viewer: Viewer, onSelect: (place: Place | null) => void): PlaceLabels {
  const { scene } = viewer
  const overlay = document.createElement('div')
  overlay.className = 'place-labels'
  viewer.container.appendChild(overlay)

  // Every known place. Its element is only created the first time it could be shown:
  // creating all ~4,800 labels at once is what made zooming in to state level stall.
  interface Entry {
    place: Place
    position: Cartesian3
    element?: HTMLDivElement
    size?: { width: number; height: number }
  }
  interface Box {
    entry: Entry
    x0: number
    x1: number
    y0: number
    y1: number
  }
  const entries: Entry[] = []
  const entriesById = new Map<string, Entry>()
  const entryKey = (place: Place) => `${place.kind}:${place.id}`
  let selected: Entry | undefined
  let shown = new Set<Entry>()
  let placed: Box[] = []
  const measure = document.createElement('canvas').getContext('2d')!

  const elementFor = (entry: Entry): HTMLDivElement => {
    if (entry.element) return entry.element
    const style = STYLES[entry.place.kind]
    const element = document.createElement('div')
    element.className = `place-label is-${entry.place.kind}`
    element.classList.toggle('is-selected', selected === entry)
    element.style.font = style.font
    element.textContent = truncateLabel(entry.place.name)
    element.hidden = true
    overlay.appendChild(element)
    measure.font = style.font
    entry.element = element
    entry.size = { width: Math.ceil(measure.measureText(element.textContent).width) + 8, height: style.size + 6 }
    return element
  }

  /**
   * Decides which labels to show and where, each time the globe is drawn after a camera move:
   * - no country names until the camera is below COUNTRY_LABELS_MAX_HEIGHT,
   * - only places within their zoom range (smaller places need you to zoom in further),
   * - not on the far side of the Earth,
   * - and not overlapping a more important label: the selected place first, then countries
   *   before states, then larger places (lower Natural Earth label level), then those nearer
   *   the middle of the screen.
   */
  let lastCameraPosition: Cartesian3 | undefined
  let lastSize = ''
  const updateVisibility = (force = false) => {
    const cameraPosition = viewer.camera.positionWC
    const { clientWidth, clientHeight } = scene.canvas
    const size = `${clientWidth}x${clientHeight}`
    const cameraMoved = !lastCameraPosition || !Cartesian3.equalsEpsilon(cameraPosition, lastCameraPosition, 0, 1)
    if (!force && !cameraMoved && size === lastSize) return
    lastCameraPosition = Cartesian3.clone(cameraPosition, lastCameraPosition)
    lastSize = size

    const height = viewer.camera.positionCartographic.height
    const occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, cameraPosition)
    const candidates: { entry: Entry; x: number; y: number; rank: number }[] = []

    for (const entry of entries) {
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
        (selected === entry ? -1000 : 0) + (place.kind === 'country' ? 0 : 100) + place.minLabel * 2 + fromCenter
      candidates.push({ entry, x: screen.x, y: screen.y, rank })
    }
    candidates.sort((a, b) => a.rank - b.rank)

    const nowShown = new Set<Entry>()
    placed = []
    for (const { entry, x, y } of candidates) {
      const element = elementFor(entry)
      const { width, height: boxHeight } = entry.size!
      const box = { entry, x0: x - width / 2, x1: x + width / 2, y0: y - boxHeight / 2, y1: y + boxHeight / 2 }
      if (placed.some((p) => box.x0 < p.x1 && p.x0 < box.x1 && box.y0 < p.y1 && p.y0 < box.y1)) continue
      placed.push(box)
      nowShown.add(entry)
      // Whole pixels keep the text crisp.
      element.style.transform = `translate(${Math.round(box.x0)}px, ${Math.round(box.y0)}px)`
      element.hidden = false
    }
    for (const entry of shown) if (!nowShown.has(entry)) entry.element!.hidden = true
    shown = nowShown
  }

  const addPlaces = (places: Place[]) => {
    if (viewer.isDestroyed()) return
    for (const place of places) {
      const entry = { place, position: Cartesian3.fromDegrees(place.longitude, place.latitude) }
      entries.push(entry)
      entriesById.set(entryKey(place), entry)
    }
    updateVisibility(true)
  }

  loadCountries()
    .then(addPlaces)
    .catch((error) => console.error('Could not load country names', error))

  // The states file is larger, so fetch it as the camera approaches state level (or when a
  // click needs it).
  let statesLoaded: Promise<void> | undefined
  const requestStates = () =>
    (statesLoaded ??= loadStates()
      .then(addPlaces)
      .catch((error) => {
        console.error('Could not load state names', error)
        // Try again at the next camera move or click.
        statesLoaded = undefined
      }))
  const loadStatesWhenClose = () => {
    if (viewer.camera.positionCartographic.height <= STATES_PRELOAD_HEIGHT) void requestStates()
  }
  const removeCameraListener = viewer.camera.changed.addEventListener(loadStatesWhenClose)
  loadStatesWhenClose()

  // Outlines for click-anywhere selection: fetched in the background once the globe is up.
  const preloadTimer = setTimeout(() => preloadRegions().catch(() => {}), 2000)

  // After each frame is drawn, so the names move in step with the globe.
  const removeRenderListener = scene.postRender.addEventListener(() => updateVisibility())

  // Clicking and hovering. The labels let pointer events through to the globe (so dragging
  // across a name still spins it); clicks are matched against the shown labels' boxes instead.
  const handler = new ScreenSpaceEventHandler(scene.canvas)
  const placeAt = ({ x, y }: Cartesian2): Place | undefined =>
    placed.find((box) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1)?.entry.place

  /**
   * The place under a click that missed every label: the state/province there once state
   * borders are showing, otherwise the country. Undefined over the sea or off the globe.
   */
  const placeUnder = async (position: Cartesian2): Promise<Place | undefined> => {
    const point = viewer.camera.pickEllipsoid(position)
    if (!point) return undefined
    const { longitude, latitude } = Ellipsoid.WGS84.cartesianToCartographic(point)
    const region = await regionAt(CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude))
    if (!region) return undefined
    if (region.stateId && viewer.camera.positionCartographic.height < STATES_MAX_HEIGHT) {
      await requestStates()
      const state = entriesById.get(`state:${region.stateId}`)
      if (state) return state.place
    }
    return entriesById.get(`country:${region.countryId}`)?.place
  }

  /** Centers the view on a place, keeping the current height. */
  const flyTo = (place: Place) => {
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(place.longitude, place.latitude, viewer.camera.positionCartographic.height),
      duration: 1,
    })
  }

  let clickId = 0
  handler.setInputAction(async (event: { position: Cartesian2 }) => {
    const id = ++clickId
    let place = placeAt(event.position)
    if (!place) {
      try {
        place = await placeUnder(event.position)
      } catch (error) {
        console.error('Could not look up the clicked place', error)
      }
    }
    // Ignore a slow lookup if another click has happened since.
    if (id !== clickId || viewer.isDestroyed()) return
    onSelect(place ?? null)
    if (place) flyTo(place)
  }, ScreenSpaceEventType.LEFT_CLICK)
  handler.setInputAction((event: { endPosition: Cartesian2 }) => {
    scene.canvas.style.cursor = placeAt(event.endPosition) ? 'pointer' : ''
  }, ScreenSpaceEventType.MOUSE_MOVE)

  return {
    highlight(place) {
      if (viewer.isDestroyed()) return
      selected?.element?.classList.remove('is-selected')
      selected = (place && entriesById.get(entryKey(place))) || undefined
      selected?.element?.classList.add('is-selected')
      updateVisibility(true)
    },
    destroy() {
      clearTimeout(preloadTimer)
      handler.destroy()
      removeRenderListener()
      removeCameraListener()
      overlay.remove()
    },
  }
}
