import { Cartesian3, Ion, type Viewer } from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { useEffect, useRef, useState } from 'react'
import { addBorders } from '../layers/borders'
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
}

interface GlobeProps {
  /** The place whose label is highlighted. */
  selectedPlace: Place | null
  /** Called when a label is clicked, or with `null` when empty globe is clicked. */
  onSelectPlace: (place: Place | null) => void
  /** Saved places, drawn as pins. */
  pins: Pin[]
  focus: Focus | null
}

/**
 * Thin React wrapper around the Cesium Viewer.
 * React owns the container element; everything inside it belongs to Cesium.
 */
export function Globe({ selectedPlace, onSelectPlace, pins, focus }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<PlaceLabels>(null)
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
    addBorders(viewer).catch((error) => console.error('Could not load borders', error))
    const labels = addPlaceLabels(viewer, (place) => onSelectRef.current(place))
    labelsRef.current = labels
    const pinLayer = addPins(viewer)
    pinLayer.set(latestPins.current)
    pinsRef.current = pinLayer
    viewerRef.current = viewer

    return () => {
      labelsRef.current = null
      pinsRef.current = null
      viewerRef.current = null
      pinLayer.destroy()
      labels.destroy()
      viewer.destroy()
    }
  }, [])

  useEffect(() => {
    labelsRef.current?.highlight(selectedPlace)
  }, [selectedPlace])

  useEffect(() => {
    latestPins.current = pins
    pinsRef.current?.set(pins)
  }, [pins])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!focus || !viewer || viewer.isDestroyed()) return
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(focus.longitude, focus.latitude, focus.height),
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
