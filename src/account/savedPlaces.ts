/**
 * The signed-in person's saved places, kept in step with the Worker (/api/saved). Changes show
 * at once and are undone if the server refuses them. Shared with the UI through SavedPlacesContext.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Account } from './firebase'
import { ACCOUNTS_ENABLED } from './useAccount'

export type SavedKind = 'country' | 'state' | 'attraction'

export interface SavedPlace {
  /** Wikidata ID. */
  placeId: string
  kind: SavedKind
  name: string
  longitude: number
  latitude: number
  savedAt: string
}

export type NewSavedPlace = Omit<SavedPlace, 'savedAt'>

export interface SavedPlaces {
  /** False when sign-in isn't set up, so hearts are hidden. */
  enabled: boolean
  /** Newest first; empty when signed out. */
  places: SavedPlace[]
  isSaved(placeId: string): boolean
  /** Saves or unsaves. Signed out, it asks the person to sign in first, then saves. */
  toggle(place: NewSavedPlace): void
  remove(placeId: string): void
  error?: string
}

const NONE: SavedPlace[] = []
const ERROR_SECONDS = 6

export const SavedPlacesContext = createContext<SavedPlaces>({
  enabled: false,
  places: NONE,
  isSaved: () => false,
  toggle: () => {},
  remove: () => {},
})

export const useSavedPlaces = () => useContext(SavedPlacesContext)

type Loaded = { owner?: string; places: SavedPlace[] }

export function useSavedPlacesStore(account: Account | null | undefined, signIn: () => Promise<boolean>): SavedPlaces {
  const owner = account?.id
  const [loaded, setLoaded] = useState<Loaded>({ places: NONE })
  const [error, setError] = useState<string>()
  /** A heart pressed while signed out, saved once the sign-in finishes. */
  const pending = useRef<NewSavedPlace>(undefined)
  const places = owner && loaded.owner === owner ? loaded.places : NONE

  /** Changes the list only if it still belongs to the same person. */
  const update = useCallback((forOwner: string, change: (list: SavedPlace[]) => SavedPlace[]) => {
    setLoaded((current) => (current.owner === forOwner ? { owner: forOwner, places: change(current.places) } : current))
  }, [])

  const fail = useCallback((message: string, reason: unknown) => {
    console.error(message, reason)
    setError(message)
  }, [])

  const save = useCallback(
    async (forOwner: string, place: NewSavedPlace) => {
      const shown: SavedPlace = { ...place, savedAt: new Date().toISOString() }
      update(forOwner, (list) => [shown, ...list.filter((p) => p.placeId !== place.placeId)])
      try {
        const { kind, name, longitude, latitude } = place
        await api(`/api/saved/${place.placeId}`, { method: 'PUT', body: JSON.stringify({ kind, name, longitude, latitude }) })
      } catch (reason) {
        update(forOwner, (list) => list.filter((p) => p !== shown))
        fail(`Couldn't save ${place.name}. Please try again.`, reason)
      }
    },
    [update, fail],
  )

  const unsave = useCallback(
    async (forOwner: string, placeId: string) => {
      const removed = places.find((p) => p.placeId === placeId)
      if (!removed) return
      update(forOwner, (list) => list.filter((p) => p.placeId !== placeId))
      try {
        await api(`/api/saved/${placeId}`, { method: 'DELETE' })
      } catch (reason) {
        update(forOwner, (list) => [removed, ...list].sort((a, b) => b.savedAt.localeCompare(a.savedAt)))
        fail(`Couldn't remove ${removed.name}. Please try again.`, reason)
      }
    },
    [places, update, fail],
  )

  // Load the list whenever someone signs in.
  useEffect(() => {
    if (!owner) return
    let current = true
    api<{ places: SavedPlace[] }>('/api/saved').then(
      (result) => {
        if (!current) return
        setLoaded({ owner, places: result.places })
        const waiting = pending.current
        pending.current = undefined
        if (waiting && !result.places.some((p) => p.placeId === waiting.placeId)) void save(owner, waiting)
      },
      (reason) => {
        if (!current) return
        setLoaded({ owner, places: NONE })
        fail("Couldn't load your saved places.", reason)
      },
    )
    return () => {
      current = false
    }
  }, [owner, save, fail])

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(undefined), ERROR_SECONDS * 1000)
    return () => clearTimeout(timer)
  }, [error])

  const ready = !!owner && loaded.owner === owner
  return {
    enabled: ACCOUNTS_ENABLED,
    places,
    error,
    isSaved: (placeId) => places.some((p) => p.placeId === placeId),
    toggle: (place) => {
      setError(undefined)
      if (!owner) {
        pending.current = place
        void signIn().then((signedIn) => {
          if (!signedIn) pending.current = undefined
        })
        return
      }
      if (!ready) return
      if (places.some((p) => p.placeId === place.placeId)) void unsave(owner, place.placeId)
      else void save(owner, place)
    },
    remove: (placeId) => {
      if (owner && ready) void unsave(owner, placeId)
    },
  }
}
