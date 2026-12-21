import { loadCountries, loadStates, type Place } from './places'
import { regionAt } from './regions'

/** A saved place or search result: a country, a state, or any other place with a location. */
interface Located {
  kind: string
  placeId: string
  longitude: number
  latitude: number
}

/**
 * The country or state to open for a saved place or search result. Any other place (an
 * attraction, a city, a canyon) opens the state or province it's in, or its country where the
 * state has no details, so its "Known for" tab may list it.
 */
export async function placeToOpen({ kind, placeId, longitude, latitude }: Located): Promise<Place | undefined> {
  if (kind === 'country') return (await loadCountries()).find((place) => place.wikidataId === placeId)
  if (kind === 'state') return (await loadStates()).find((place) => place.wikidataId === placeId)
  const region = await regionAt(longitude, latitude)
  if (!region) return undefined
  const state = region.stateId ? (await loadStates()).find((place) => place.id === region.stateId) : undefined
  if (state?.wikidataId) return state
  return (await loadCountries()).find((place) => place.id === region.countryId)
}
