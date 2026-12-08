import { Ion } from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { useEffect, useRef, useState } from 'react'
import { addBorders } from '../layers/borders'
import { addPlaceLabels, type PlaceLabels } from '../layers/labels'
import type { Place } from '../places/places'
import { StatusOverlay } from '../ui/StatusOverlay'
import { createViewer, type GlobeStatus } from './createViewer'

const ionToken = import.meta.env.VITE_CESIUM_ION_TOKEN

interface GlobeProps {
  /** The place whose label is highlighted. */
  selectedPlace: Place | null
  /** Called when a label is clicked, or with `null` when empty globe is clicked. */
  onSelectPlace: (place: Place | null) => void
}

/**
 * Thin React wrapper around the Cesium Viewer.
 * React owns the container element; everything inside it belongs to Cesium.
 */
export function Globe({ selectedPlace, onSelectPlace }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<PlaceLabels>(null)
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

    return () => {
      labelsRef.current = null
      labels.destroy()
      viewer.destroy()
    }
  }, [])

  useEffect(() => {
    labelsRef.current?.highlight(selectedPlace)
  }, [selectedPlace])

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
