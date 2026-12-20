import { useCallback, useMemo, useState } from 'react'
import { SavedPlacesContext, useSavedPlacesStore, type SavedKind, type SavedPlace } from './account/savedPlaces'
import { useAccount } from './account/useAccount'
import { Globe, type Focus } from './globe/Globe'
import { placeForSaved } from './places/lookup'
import type { Place } from './places/places'
import { AccountMenu } from './ui/AccountMenu'
import { PlaceSidebar } from './ui/PlaceSidebar'
import { SavedPlacesPanel } from './ui/SavedPlacesPanel'
import { VersionBadge } from './ui/VersionBadge'

/** How high the camera goes when opening a saved place: state borders show below 3,000 km. */
const FOCUS_HEIGHT: Record<SavedKind, number> = {
  country: 6_000_000,
  state: 1_500_000,
  attraction: 300_000,
}

export default function App() {
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [savedOpen, setSavedOpen] = useState(false)
  const closeSidebar = useCallback(() => setSelectedPlace(null), [])
  const closeSaved = useCallback(() => setSavedOpen(false), [])

  const account = useAccount()
  const saved = useSavedPlacesStore(account.account, account.signIn)
  const pins = useMemo(
    () => saved.places.map(({ placeId, name, longitude, latitude }) => ({ id: placeId, name, longitude, latitude })),
    [saved.places],
  )

  const openSaved = useCallback((place: SavedPlace) => {
    setSavedOpen(false)
    setFocus({ longitude: place.longitude, latitude: place.latitude, height: FOCUS_HEIGHT[place.kind] })
    placeForSaved(place).then(
      (found) => found && setSelectedPlace(found),
      (error) => console.error('Could not open the saved place', error),
    )
  }, [])

  return (
    <SavedPlacesContext.Provider value={saved}>
      <Globe selectedPlace={selectedPlace} onSelectPlace={setSelectedPlace} pins={pins} focus={focus} />
      <AccountMenu {...account} savedCount={saved.places.length} onShowSaved={() => setSavedOpen(true)} />
      {savedOpen && account.account && <SavedPlacesPanel onOpen={openSaved} onClose={closeSaved} />}
      <VersionBadge />
      <PlaceSidebar place={selectedPlace} onClose={closeSidebar} />
      {saved.error && (
        <p className="toast" role="alert">
          {saved.error}
        </p>
      )}
    </SavedPlacesContext.Provider>
  )
}
