import { Cartesian3, Ion, Math as CesiumMath, PerspectiveFrustum, type Viewer } from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { useEffect, useRef, useState } from 'react'
import { addBorders, type Borders } from '../layers/borders'
import { addHighlight, type Highlight } from '../layers/highlight'
import { addPlaceLabels, type PlaceLabels } from '../layers/labels'
import { addPins, type Pin, type PinLayer } from '../layers/pins'
import type { Place } from '../places/places'
import type { Bounds } from '../places/regions'
import { StatusOverlay } from '../ui/StatusOverlay'
import { createViewer, type GlobeStatus } from './createViewer'

const ionToken = import.meta.env.VITE_CESIUM_ION_TOKEN

/** A spot to fly the camera to; a new object flies again, even to the same spot. */
export interface Focus {
  longitude: number
  latitude: number
  /** Camera height in meters. */
  height: number
  /** How far the place stretches, if known: the view then fits it all, instead of using `height`. */
  bounds?: Bounds
  /** Screen pixels covered on the right or along the bottom (the sidebar): the spot is centered in the rest. */
  covered?: { right?: number; bottom?: number }
}

/** Room left around a place that is fitted to the screen. */
const FIT_MARGIN = 1.35
/** Tiny islands aren't zoomed into further than this, nor continents-wide ranges out further (meters). */
const FIT_MIN_HEIGHT = 20_000
const FIT_MAX_HEIGHT = 12_000_000

/**
 * Where the camera goes so that the focus spot sits in the middle of the uncovered part of the
 * screen. Moves the camera east (the spot then shows left of center) or south (the spot shows
 * higher) by the distance half the covered pixels span at that height; flat-ground arithmetic,
 * close enough at the heights we fly to.
 */
function cameraSpot(viewer: Viewer, focus: Focus): Cartesian3 {
  const { covered, bounds } = focus
  let { longitude, latitude, height } = focus
  const { frustum } = viewer.camera
  const canvas = viewer.scene.canvas
  if (bounds) {
    longitude = (bounds.west + bounds.east) / 2
    latitude = (bounds.south + bounds.north) / 2
  }
  if ( !(frustum instanceof PerspectiveFrustum) || !canvas.clientWidth || !canvas.clientHeight) {
    return Cartesian3.fromDegrees(longitude, latitude, height)
  }
  // Meters of ground per screen pixel, straight down from this height.
  const perPixelAt = (height: number) =>
    (2 * height * Math.tan((frustum.fovy ?? CesiumMath.PI_OVER_THREE) / 2)) / canvas.clientHeight
  const metersPerDegree = 111_320
  const metersPerDegreeEast = metersPerDegree * Math.max(Math.cos(CesiumMath.toRadians(latitude)), 0.2)
  const { right = 0, bottom = 0 } = covered ?? {}
  if (bounds) {
    const across = ((bounds.east - bounds.west) * metersPerDegreeEast) / Math.max(canvas.clientWidth - right, 100)
    const down = ((bounds.north - bounds.south) * metersPerDegree) / Math.max(canvas.clientHeight - bottom, 100)
    height = CesiumMath.clamp((Math.max(across, down) * FIT_MARGIN) / perPixelAt(1), FIT_MIN_HEIGHT, FIT_MAX_HEIGHT)
  }
  const perPixel = perPixelAt(height)
  const east = ((right / 2) * perPixel) / metersPerDegreeEast
  const south = ((bottom / 2) * perPixel) / metersPerDegree
  return Cartesian3.fromDegrees(longitude + east, Math.max(latitude - south, -89), height)
}

interface GlobeProps {
  /** The open place: its land and its label are highlighted. */
  selectedPlace: Place | null
  /** Called when a label is clicked, or with `null` when empty globe is clicked. */
  onSelectPlace: (place: Place | null) => void
  /** Saved places, drawn as pins. */
  pins: Pin[]
  focus: Focus | null
  /** Whether state/province borders and names are drawn (countries' always are). */
  statesShown: boolean
  /** Whether city names are drawn. */
  citiesShown: boolean
}

/**
 * Thin React wrapper around the Cesium Viewer.
 * React owns the container element; everything inside it belongs to Cesium.
 */
export function Globe({ selectedPlace, onSelectPlace, pins, focus, statesShown, citiesShown }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<PlaceLabels>(null)
  const highlightRef = useRef<Highlight>(null)
  const bordersRef = useRef<Borders>(null)
  const latestStatesShown = useRef(statesShown)
  const latestCitiesShown = useRef(citiesShown)
  const viewerRef = useRef<Viewer>(null)
  const pinsRef = useRef<PinLayer>(null)
  const latestPins = useRef(pins)
  const [status, setStatus] = useState<GlobeStatus>('loading')

  // Cesium keeps the click handler for the viewer's lifetime, so route it through a ref
  // to always reach the latest callback.
  const onSelectRef = useRef(onSelectPlace)
  useEffect(() => {
    onSelectRef.current = onSelectPlace
  }, [onSelectPlace])

  useEffect(() => {
    if (!ionToken || !containerRef.current) return

    Ion.defaultAccessToken = ionToken
    let viewer: ReturnType<typeof createViewer>
    try {
      viewer = createViewer(containerRef.current, setStatus)
    } catch (error) {
      // Most likely WebGL is unavailable (old device, or disabled in the browser).
      console.error('Could not start the globe', error)
      // Reporting a failure of the external system (WebGL) is what this effect is for.
      // oxlint-disable-next-line react/set-state-in-effect
      setStatus('error')
      return
    }
    const borders = addBorders(viewer)
    borders.setStatesShown(latestStatesShown.current)
    bordersRef.current = borders
    const highlight = addHighlight(viewer)
    highlightRef.current = highlight
    const labels = addPlaceLabels(viewer, (place) => onSelectRef.current(place))
    labels.setShown('state', latestStatesShown.current)
    labels.setShown('city', latestCitiesShown.current)
    labelsRef.current = labels
    const pinLayer = addPins(viewer)
    pinLayer.set(latestPins.current)
    labels.avoid(latestPins.current)
    pinsRef.current = pinLayer
    viewerRef.current = viewer

    return () => {
      labelsRef.current = null
      highlightRef.current = null
      bordersRef.current = null
      pinsRef.current = null
      viewerRef.current = null
      highlight.destroy()
      pinLayer.destroy()
      labels.destroy()
      viewer.destroy()
    }
  }, [])

  useEffect(() => {
    labelsRef.current?.highlight(selectedPlace)
    highlightRef.current?.show(selectedPlace)
  }, [selectedPlace])

  useEffect(() => {
    latestStatesShown.current = statesShown
    bordersRef.current?.setStatesShown(statesShown)
    labelsRef.current?.setShown('state', statesShown)
  }, [statesShown])

  useEffect(() => {
    latestCitiesShown.current = citiesShown
    labelsRef.current?.setShown('city', citiesShown)
  }, [citiesShown])

  useEffect(() => {
    latestPins.current = pins
    pinsRef.current?.set(pins)
    labelsRef.current?.avoid(pins)
  }, [pins])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!focus || !viewer || viewer.isDestroyed()) return
    viewer.camera.flyTo({
      destination: cameraSpot(viewer, focus),
      duration: 1.5,
    })
  }, [focus])

  if (!ionToken) return <MissingToken />

  return (
    <>
      <div ref={containerRef} className="globe" />
      <StatusOverlay status={status} />
    </>
  )
}

function MissingToken() {
  return (
    <div className="globe-message">
      <h1>Cesium ion token missing</h1>
      <p>
        Copy <code>.env.example</code> to <code>.env.local</code>, set <code>VITE_CESIUM_ION_TOKEN</code>, then
        restart <code>npm run dev</code>.
      </p>
    </div>
  )
}
