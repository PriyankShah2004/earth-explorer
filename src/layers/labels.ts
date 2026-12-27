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
import { loadCities, loadCountries, loadStates, type City, type Place, type CountryPlace, type StatePlace } from '../places/places'
import { preloadRegions, regionAt } from '../places/regions'
import { STATES_MAX_HEIGHT, STATES_PRELOAD_HEIGHT } from './borders'
import { findRoom, type Rect } from './labelRoom'

/** Lines longer than this many characters are shortened with an ellipsis. */
const MAX_LABEL_LENGTH = 20
/**
 * Country and state names at least this long go on two lines, e.g. "Bosnia and / Herzegovina".
 * Half as wide, they fit between their neighbours instead of waiting for room to open up.
 */
const WRAP_LENGTH = 17
/** Extra space between the two lines of a wrapped name, in pixels. */
const LINE_GAP = 2

/**
 * Turns Natural Earth's label zoom level into the highest camera height (meters) at which the
 * label shows. Each level halves the height, so smaller places appear as you zoom in. Using camera
 * height (not distance to each label) means names across the whole screen appear together.
 */
const LABEL_HEIGHT_SCALE = 2.4e8
/** State names start a little higher than Natural Earth suggests, so they lead the cities in. */
const STATE_HEIGHT_SCALE = 3.6e8
/** Cities use web-map zoom levels, which run on a different scale from the region levels. */
const CITY_HEIGHT_SCALE = 1.2e8
const maxHeight = (place: Labeled) => {
  if (place.kind === 'city') return Math.min(CITY_HEIGHT_SCALE / 2 ** place.minLabel, CITY_LABELS_MAX_HEIGHT)
  // State labels never show before state borders do.
  if (place.kind === 'state') return Math.min(STATE_HEIGHT_SCALE / 2 ** place.minLabel, STATES_MAX_HEIGHT)
  return LABEL_HEIGHT_SCALE / 2 ** place.minLabel
}

/** Everything with a name on the globe. Only countries and states can be clicked. */
type Labeled = CountryPlace | StatePlace | City

/**
 * No city names above this camera height (meters); the largest cities show from here down. Kept
 * below STATES_MAX_HEIGHT, so zooming in shows countries, then states, then cities.
 */
const CITY_LABELS_MAX_HEIGHT = 3_000_000
/**
 * Which names win when a city's and a state's overlap: cities at or below this Natural Earth level
 * (about 250, e.g. Chicago, Boston) always; every city once the camera is below CITIES_FIRST_HEIGHT,
 * where you're looking at cities and the state's name is no longer much help.
 */
const MAJOR_CITY_LEVEL = 4
const CITIES_FIRST_HEIGHT = 1_000_000

/**
 * Where a city's dot sits inside its label: the label's left padding (index.css) holds the dot,
 * so the dot, not the middle of the name, marks the city.
 */
const CITY_DOT_X = 7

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
  city: labelStyle(500, 13),
}
/** Pin names (index.css `.globe-pin-name`), so other names can keep clear of them. */
const PIN_FONT = '500 12px system-ui, "Segoe UI", sans-serif'
const scratchWindow = new Cartesian2()

/** Which kinds of name win when two would overlap (lower wins). */
function kindRank(place: Labeled, height: number): number {
  if (place.kind === 'country') return 0
  if (place.kind === 'state') return 100
  return place.minLabel <= MAJOR_CITY_LEVEL || height < CITIES_FIRST_HEIGHT ? 50 : 200
}

function truncateLabel(name: string, max = MAX_LABEL_LENGTH) {
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name
}

/**
 * The lines a name is drawn on: one, or two for a long country or state name, split at the space
 * that makes the longer line shortest. Cities stay on one line beside their dot.
 */
export function labelLines(name: string, kind: Labeled['kind']): string[] {
  if (kind === 'city' || name.length < WRAP_LENGTH) return [truncateLabel(name)]
  let best: string[] | undefined
  for (let i = name.indexOf(' '); i > 0; i = name.indexOf(' ', i + 1)) {
    const lines = [name.slice(0, i), name.slice(i + 1)]
    if (!best || Math.max(...lines.map((line) => line.length)) < Math.max(...best.map((line) => line.length))) {
      best = lines
    }
  }
  return (best ?? [name]).map((line) => truncateLabel(line))
}

export interface PlaceLabels {
  /** Highlights the selected place's label, or clears the highlight with `null`. */
  highlight(place: Place | null): void
  /** Pins drawn over the globe (pins.ts): names are kept from appearing underneath them. */
  avoid(pins: { name: string; longitude: number; latitude: number }[]): void
  /**
   * Shows or hides state or city names. Both show at first. While states are hidden, a click opens the
   * country, and only the selected state keeps its name.
   */
  setShown(kind: 'state' | 'city', shown: boolean): void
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
    place: Labeled
    position: Cartesian3
    element?: HTMLDivElement
    size?: { width: number; height: number }
  }
  interface Box extends Rect {
    /** Unset for a pin, which is only something to keep clear of. */
    entry?: Entry
  }
  const entries: Entry[] = []
  const entriesById = new Map<string, Entry>()
  const entryKey = (place: Place) => `${place.kind}:${place.id}`
  let pins: { position: Cartesian3; width: number }[] = []
  let selectedPlace: Place | null = null
  let selected: Entry | undefined
  const hiddenKinds = new Set<Labeled['kind']>()
  let shown = new Set<Entry>()
  let placed: Box[] = []
  const measure = document.createElement('canvas').getContext('2d')!

  const elementFor = (entry: Entry): HTMLDivElement => {
    if (entry.element) return entry.element
    const style = STYLES[entry.place.kind]
    const element = document.createElement('div')
    element.className = `place-label is-${entry.place.kind}`
    if (entry.place.kind === 'city' && entry.place.capital) element.classList.add('is-capital')
    element.classList.toggle('is-selected', selected === entry)
    element.style.font = style.font
    const lines = labelLines(entry.place.name, entry.place.kind)
    element.textContent = lines.join('\n')
    if (lines.length > 1) {
      element.classList.add('is-wrapped')
      element.style.lineHeight = `${style.size + LINE_GAP}px`
    }
    element.hidden = true
    overlay.appendChild(element)
    measure.font = style.font
    entry.element = element
    // Padding from index.css: 4px each side, and room for the dot on a city.
    const padding = entry.place.kind === 'city' ? 18 : 8
    const textWidth = Math.max(...lines.map((line) => measure.measureText(line).width))
    entry.size = {
      width: Math.ceil(textWidth) + padding,
      height: lines.length * (style.size + (lines.length > 1 ? LINE_GAP : 0)) + 6,
    }
    return element
  }

  /**
   * How far a state's name may move to make room: to the state's edge, north and south of its spot
   * at (x, y), in pixels. Without this, a city near a state's middle (Lucknow, in Uttar Pradesh)
   * hides the state's name at nearly every zoom.
   */
  const roomFor = (place: Labeled, x: number, y: number): [number, number][] => {
    if (place.kind !== 'state') return []
    return [place.roomNorth ?? 0, -(place.roomSouth ?? 0)].flatMap((degrees) => {
      if (!degrees) return []
      const edge = Cartesian3.fromDegrees(place.longitude, place.latitude + degrees)
      const screen = SceneTransforms.worldToWindowCoordinates(scene, edge, scratchWindow)
      return screen ? [[screen.x - x, screen.y - y] as [number, number]] : []
    })
  }

  /**
   * Decides which labels to show and where, each time the globe is drawn after a camera move:
   * - no country names until the camera is below COUNTRY_LABELS_MAX_HEIGHT,
   * - only places within their zoom range (smaller places need you to zoom in further),
   * - not on the far side of the Earth,
   * - not under a pin,
   * - and not overlapping a more important label: the selected place first, then countries, then
   *   major cities (all cities when close in), then states, then other cities; within each, larger
   *   places (lower Natural Earth level) first, then those nearer the middle of the screen.
   * A state's name first tries to move out of the way, within the state.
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
      if (hiddenKinds.has(place.kind) && selected !== entry) continue
      if (height > maxHeight(place)) continue
      if (!occluder.isPointVisible(entry.position)) continue
      const screen = SceneTransforms.worldToWindowCoordinates(scene, entry.position, scratchWindow)
      if (!screen || screen.x < -100 || screen.y < -50 || screen.x > clientWidth + 100 || screen.y > clientHeight + 50) {
        continue
      }
      const fromCenter = Math.hypot(screen.x - clientWidth / 2, screen.y - clientHeight / 2) / clientWidth
      const rank = (selected === entry ? -1000 : 0) + kindRank(place, height) + place.minLabel * 2 + fromCenter
      candidates.push({ entry, x: screen.x, y: screen.y, rank })
    }
    candidates.sort((a, b) => a.rank - b.rank)

    const nowShown = new Set<Entry>()
    placed = []
    // Pins first: a pin's dot and name (pins.ts, index.css) take their space before any label.
    for (const pin of pins) {
      if (!occluder.isPointVisible(pin.position)) continue
      const screen = SceneTransforms.worldToWindowCoordinates(scene, pin.position, scratchWindow)
      if (screen) placed.push({ x0: screen.x - 8, x1: screen.x + 9 + pin.width, y0: screen.y - 10, y1: screen.y + 10 })
    }
    for (const { entry, x, y } of candidates) {
      const element = elementFor(entry)
      const { width, height: boxHeight } = entry.size!
      const x0 = entry.place.kind === 'city' ? x - CITY_DOT_X : x - width / 2
      const spot = { entry, x0, x1: x0 + width, y0: y - boxHeight / 2, y1: y + boxHeight / 2 }
      const box = findRoom(spot, placed, () => roomFor(entry.place, x, y))
      if (!box) continue
      placed.push(box)
      nowShown.add(entry)
      // Whole pixels keep the text crisp.
      element.style.transform = `translate(${Math.round(box.x0)}px, ${Math.round(box.y0)}px)`
      element.hidden = false
    }
    for (const entry of shown) if (!nowShown.has(entry)) entry.element!.hidden = true
    shown = nowShown
  }

  const select = (place: Place | null) => {
    selected?.element?.classList.remove('is-selected')
    selectedPlace = place
    selected = (place && entriesById.get(entryKey(place))) || undefined
    selected?.element?.classList.add('is-selected')
  }

  const addPlaces = (places: Labeled[]) => {
    if (viewer.isDestroyed()) return
    for (const place of places) {
      const entry = { place, position: Cartesian3.fromDegrees(place.longitude, place.latitude) }
      entries.push(entry)
      if (place.kind !== 'city') entriesById.set(entryKey(place), entry)
    }
    // A place opened from search can be selected before its name has loaded.
    if (selectedPlace && !selected) select(selectedPlace)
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
  // Cities likewise, a little before the first ones would show.
  let citiesLoaded: Promise<void> | undefined
  const requestCities = () =>
    (citiesLoaded ??= loadCities()
      .then(addPlaces)
      .catch((error) => {
        console.error('Could not load city names', error)
        citiesLoaded = undefined
      }))
  const loadWhenClose = () => {
    const height = viewer.camera.positionCartographic.height
    if (height <= STATES_PRELOAD_HEIGHT) void requestStates()
    if (!hiddenKinds.has('city') && height <= CITY_LABELS_MAX_HEIGHT * 1.5) void requestCities()
  }
  const removeCameraListener = viewer.camera.changed.addEventListener(loadWhenClose)
  loadWhenClose()

  // Outlines for click-anywhere selection: fetched in the background once the globe is up.
  const preloadTimer = setTimeout(() => preloadRegions().catch(() => {}), 2000)

  // After each frame is drawn, so the names move in step with the globe.
  const removeRenderListener = scene.postRender.addEventListener(() => updateVisibility())

  // Clicking and hovering. The labels let pointer events through to the globe (so dragging
  // across a name still spins it); clicks are matched against the shown labels' boxes instead.
  const handler = new ScreenSpaceEventHandler(scene.canvas)
  // City names aren't clickable yet: a click on one opens the state or country around it.
  const clickable = (entry: Entry | undefined): Place | undefined =>
    entry && entry.place.kind !== 'city' ? entry.place : undefined
  const placeAt = ({ x, y }: Cartesian2): Place | undefined =>
    clickable(placed.find((box) => clickable(box.entry) && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1)?.entry)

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
    if (region.stateId && !hiddenKinds.has('state') && viewer.camera.positionCartographic.height < STATES_MAX_HEIGHT) {
      await requestStates()
      const state = entriesById.get(`state:${region.stateId}`)
      if (state) return clickable(state)
    }
    return clickable(entriesById.get(`country:${region.countryId}`))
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
      select(place)
      updateVisibility(true)
    },
    avoid(newPins) {
      if (viewer.isDestroyed()) return
      measure.font = PIN_FONT
      // The name's width plus its padding (6px each side).
      pins = newPins.map((pin) => ({
        position: Cartesian3.fromDegrees(pin.longitude, pin.latitude),
        width: Math.ceil(measure.measureText(pin.name).width) + 12,
      }))
      updateVisibility(true)
    },
    setShown(kind, shown) {
      if (viewer.isDestroyed() || shown !== hiddenKinds.has(kind)) return
      if (shown) hiddenKinds.delete(kind)
      else hiddenKinds.add(kind)
      loadWhenClose()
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
