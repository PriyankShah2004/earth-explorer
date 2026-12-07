import { Ion } from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { useEffect, useRef, useState } from 'react'
import { addBorders } from '../layers/borders'
import { StatusOverlay } from '../ui/StatusOverlay'
import { createViewer, type GlobeStatus } from './createViewer'

const ionToken = import.meta.env.VITE_CESIUM_ION_TOKEN

/**
 * Thin React wrapper around the Cesium Viewer.
 * React owns the container element; everything inside it belongs to Cesium.
 */
export function Globe() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<GlobeStatus>('loading')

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

    return () => viewer.destroy()
  }, [])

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
