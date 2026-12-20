import { useCallback, useState } from 'react'
import { Globe } from './globe/Globe'
import type { Place } from './places/places'
import { AccountMenu } from './ui/AccountMenu'
import { PlaceSidebar } from './ui/PlaceSidebar'
import { VersionBadge } from './ui/VersionBadge'

export default function App() {
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null)
  const closeSidebar = useCallback(() => setSelectedPlace(null), [])

  return (
    <>
      <Globe selectedPlace={selectedPlace} onSelectPlace={setSelectedPlace} />
      <AccountMenu />
      <VersionBadge />
      <PlaceSidebar place={selectedPlace} onClose={closeSidebar} />
    </>
  )
}
