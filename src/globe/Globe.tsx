import { Cartesian3, Ion, Math as CesiumMath, PerspectiveFrustum, type Viewer } from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { useEffect, useRef, useState } from 'react'
import { addBorders, type Borders } from '../layers/borders'
import { addHighlight, type Highlight } from '../layers/highlight'
import { addPlaceLabels, type PlaceLabels } from '../layers/labels'
import { addPins, type Pin, type PinLayer } from '../layers/pins'
import type { Place } from '../places/places'
import { StatusOverlay } from '../ui/StatusOverlay'
import { createViewer, type GlobeStatus } from './createViewer'

const ionToken = import.meta.env.VITE_CESIUM_ION_TOKEN

/** A spot to fly the camera to; a new object flies again, even to the same spot. */
export interface Focus {
  longitude: number
  latitude: number
  /** Camera height in meters. */
  height: number
  /** Screen pixels covered on the right or along the bottom (the sidebar): the spot is centered in the rest. */
  covered?: { right?: number; bottom?: number }
}

/**
 * Where the camera goes so that the focus spot sits in the middle of the uncovered part of the
 * screen. Moves the camera east (the spot then shows left of center) or south (the spot shows
 * higher) by the distance half the covered pixels span at that height; flat-ground arithmetic,
 * close enough at the heights we fly to.
 */
function cameraSpot(viewer: Viewer, { longitude, latitude, height, covered }: Focus): Cartesian3 {
  const { frustum } = viewer.camera
  const canvas = viewer.scene.canvas
  if (!covered || !(frustum instanceof PerspectiveFrustum) || !canvas.clientWidth || !canvas.clientHeight) {
    return Cartesian3.fromDegrees(longitude, latitude, height)
  }
  // Meters of ground per screen pixel, straight down from this height.
  const perPixel = (2 * height * Math.tan((frustum.fovy ?? CesiumMath.PI_OVER_THREE) / 2)) / canvas.clientHeight
  const metersPerDegree = 111_320
  const east = (((covered.right ?? 0) / 2) * perPixel) / (metersPerDegree * Math.max(Math.cos(CesiumMath.toRadians(latitude)), 0.2))
  const south = (((covered.bottom ?? 0) / 2) * perPixel) / metersPerDegree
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
  /** Whether state/province borders are drawn (country borders always are). */
  stateBordersShown: boolean
}

/**
 * Thin React wrapper around the Cesium Viewer.
 * React owns the container element; everything inside it belongs to Cesium.
 */
export function Globe({ selectedPlace, onSelectPlace, pins, focus, stateBordersShown }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<PlaceLabels>(null)
  const highlightRef = useRef<Highlight>(null)
  const bordersRef = useRef<Borders>(null)
  const latestStateBordersShown = useRef(stateBordersShown)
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
    borders.setStatesShown(latestStateBordersShown.current)
    bordersRef.current = borders
    const highlight = addHighlight(viewer)
    highlightRef.current = highlight
    const labels = addPlaceLabels(viewer, (place) => onSelectRef.current(place))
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
    latestStateBordersShown.current = stateBordersShown
    bordersRef.current?.setStatesShown(stateBordersShown)
  }, [stateBordersShown])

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
