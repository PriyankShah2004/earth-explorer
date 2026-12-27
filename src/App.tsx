import { useCallback, useMemo, useRef, useState } from 'react'
import { SavedPlacesContext, useSavedPlacesStore, type SavedKind, type SavedPlace } from './account/savedPlaces'
import { useAccount } from './account/useAccount'
import { Globe, type Focus } from './globe/Globe'
import { placeToOpen } from './places/lookup'
import type { Place } from './places/places'
import type { SearchKind, SearchResult } from './places/search'
import { AccountMenu } from './ui/AccountMenu'
import { LayerToggles } from './ui/LayerToggles'
import { PlaceSidebar } from './ui/PlaceSidebar'
import { SavedPlacesPanel } from './ui/SavedPlacesPanel'
import { SearchBox } from './ui/SearchBox'
import { useShown } from './ui/useShown'
import { VersionBadge } from './ui/VersionBadge'

/** How high the camera goes when opening a place: state borders show below 4,500 km. */
const FOCUS_HEIGHT: Record<SavedKind | SearchKind, number> = {
  country: 6_000_000,
  state: 1_500_000,
  attraction: 300_000,
  // Anything from a tower to a canyon: close enough to see it, far enough to see around it.
  place: 100_000,
}

/** The screen the sidebar covers, as sized in index.css: a 420px panel, or the bottom 55% on phones. */
function sidebarCover(): Focus['covered'] {
  return window.innerWidth <= 600 ? { bottom: window.innerHeight * 0.55 } : { right: Math.min(420, window.innerWidth) }
}

export default function App() {
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [savedOpen, setSavedOpen] = useState(false)
  const [found, setFound] = useState<SearchResult | null>(null)
  const [stateBordersShown, setStateBordersShown] = useShown('stateBordersShown')
  const [citiesShown, setCitiesShown] = useShown('citiesShown')
  /** The sidebar is folded down to a bar. Every newly opened place starts unfolded. */
  const [minimized, setMinimized] = useState(false)
  const closeSidebar = useCallback(() => setSelectedPlace(null), [])
  const closeSaved = useCallback(() => setSavedOpen(false), [])

  const account = useAccount()
  const saved = useSavedPlacesStore(account.account, account.signIn)
  const pins = useMemo(() => {
    const savedPins = saved.places.map(({ placeId, name, longitude, latitude }) => ({ id: placeId, name, longitude, latitude }))
    // A found place (not a whole country or state) gets a pin of its own, unless it's saved.
    if (!found || found.kind !== 'place' || savedPins.some((pin) => pin.id === found.id)) return savedPins
    return [...savedPins, { id: found.id, name: found.name, longitude: found.longitude, latitude: found.latitude, found: true }]
  }, [saved.places, found])

  /** Flies to a saved place or search result and opens the sidebar for it. */
  const latestTrip = useRef(0)
  const goTo = useCallback(
    async (place: { kind: SavedKind | SearchKind; placeId: string; name: string; longitude: number; latitude: number }) => {
      const trip = ++latestTrip.current
      const opened = await placeToOpen(place).catch((error) => console.error('Could not open the place', error))
      // Something else was chosen while this one loaded.
      if (trip !== latestTrip.current) return
      const { longitude, latitude } = place
      setFocus({ longitude, latitude, height: FOCUS_HEIGHT[place.kind], bounds: opened?.bounds, covered: sidebarCover() })
      if (opened) setSelectedPlace(opened.place)
      setMinimized(false)
    },
    [],
  )

  /** A click on the globe, which also overrides a search result still loading. */
  const selectOnGlobe = useCallback((place: Place | null) => {
    latestTrip.current++
    setSelectedPlace(place)
    // When closing, it stays folded while it slides away.
    if (place) setMinimized(false)
  }, [])

  const openSaved = useCallback(
    (place: SavedPlace) => {
      setSavedOpen(false)
      goTo(place)
    },
    [goTo],
  )

  const openFound = useCallback(
    (result: SearchResult) => {
      setFound(result)
      goTo({ ...result, placeId: result.id })
    },
    [goTo],
  )

  return (
    <SavedPlacesContext.Provider value={saved}>
      <Globe
        selectedPlace={selectedPlace}
        onSelectPlace={selectOnGlobe}
        pins={pins}
        focus={focus}
        stateBordersShown={stateBordersShown}
        citiesShown={citiesShown}
      />
      <div className="top-bar">
        <AccountMenu {...account} savedCount={saved.places.length} onShowSaved={() => setSavedOpen(true)} />
        <SearchBox onChoose={openFound} />
      </div>
      <LayerToggles
        stateBorders={{ shown: stateBordersShown, onChange: setStateBordersShown }}
        cities={{ shown: citiesShown, onChange: setCitiesShown }}
      />
      {savedOpen && account.account && <SavedPlacesPanel onOpen={openSaved} onClose={closeSaved} />}
      <VersionBadge />
      <PlaceSidebar place={selectedPlace} minimized={minimized} onMinimize={setMinimized} onClose={closeSidebar} />
      {saved.error && (
        <p className="toast" role="alert">
          {saved.error}
        </p>
      )}
    </SavedPlacesContext.Provider>
  )
}
