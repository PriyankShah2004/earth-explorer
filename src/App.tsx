import { useCallback, useState } from 'react'
import { Globe } from './globe/Globe'
import type { Place } from './places/places'
import { PlaceSidebar } from './ui/PlaceSidebar'

export default function App() {
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null)
  const closeSidebar = useCallback(() => setSelectedPlace(null), [])

  return (
    <>
      <Globe selectedPlace={selectedPlace} onSelectPlace={setSelectedPlace} />
      <PlaceSidebar place={selectedPlace} onClose={closeSidebar} />
    </>
  )
}
