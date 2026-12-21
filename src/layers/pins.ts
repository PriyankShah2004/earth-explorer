import { Cartesian2, Cartesian3, Ellipsoid, EllipsoidalOccluder, SceneTransforms, Viewer } from 'cesium'

export interface Pin {
  id: string
  name: string
  longitude: number
  latitude: number
  /** The place last searched for, drawn apart from saved places. */
  found?: boolean
}

export interface PinLayer {
  /** Replaces the pins shown. */
  set(pins: Pin[]): void
  destroy(): void
}

/**
 * Saved places as pins with their names: HTML over the globe, like the place names (labels.ts).
 * They let clicks through, so clicking a pin opens the country or state it's in.
 */
export function addPins(viewer: Viewer): PinLayer {
  const { scene } = viewer
  const overlay = document.createElement('div')
  overlay.className = 'globe-pins'
  viewer.container.appendChild(overlay)
  let items: { position: Cartesian3; element: HTMLDivElement }[] = []
  const scratch = new Cartesian2()

  // After each frame is drawn, so the pins move in step with the globe.
  const removeListener = scene.postRender.addEventListener(() => {
    if (!items.length) return
    const occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, viewer.camera.positionWC)
    for (const { position, element } of items) {
      const screen = occluder.isPointVisible(position) && SceneTransforms.worldToWindowCoordinates(scene, position, scratch)
      element.hidden = !screen
      // Whole pixels keep the name crisp.
      if (screen) element.style.transform = `translate(${Math.round(screen.x)}px, ${Math.round(screen.y)}px)`
    }
  })

  return {
    set(pins) {
      if (viewer.isDestroyed()) return
      items = pins.map((pin) => {
        const element = document.createElement('div')
        element.className = pin.found ? 'globe-pin is-found' : 'globe-pin'
        element.hidden = true
        const name = document.createElement('span')
        name.className = 'globe-pin-name'
        name.textContent = pin.name
        element.append(name)
        return { position: Cartesian3.fromDegrees(pin.longitude, pin.latitude), element }
      })
      overlay.replaceChildren(...items.map((item) => item.element))
      scene.requestRender()
    },
    destroy() {
      removeListener()
      overlay.remove()
    },
  }
}
