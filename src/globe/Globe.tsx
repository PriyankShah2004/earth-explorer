import { Ion } from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { useEffect, useRef } from 'react'
import { addBorders } from '../layers/borders'
import { createViewer } from './createViewer'

const ionToken = import.meta.env.VITE_CESIUM_ION_TOKEN

/**
 * Thin React wrapper around the Cesium Viewer.
 * React owns the container element; everything inside it belongs to Cesium.
 */
export function Globe() {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!ionToken || !containerRef.current) return

    Ion.defaultAccessToken = ionToken
    const viewer = createViewer(containerRef.current)
    addBorders(viewer).catch((error) => console.error('Could not load borders', error))

    return () => viewer.destroy()
  }, [])

  if (!ionToken) return <MissingToken />

  return <div ref={containerRef} className="globe" />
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
