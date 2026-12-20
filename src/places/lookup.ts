import type { SavedPlace } from '../account/savedPlaces'
import { loadCountries, loadStates, type Place } from './places'
import { regionAt } from './regions'

/**
 * The country or state to open for a saved place. A saved attraction opens the state or province
 * it's in (or its country, where the state has no details), where its "Known for" tab may list it.
 */
export async function placeForSaved({ kind, placeId, longitude, latitude }: SavedPlace): Promise<Place | undefined> {
  if (kind === 'country') return (await loadCountries()).find((place) => place.wikidataId === placeId)
  if (kind === 'state') return (await loadStates()).find((place) => place.wikidataId === placeId)
  const region = await regionAt(longitude, latitude)
  if (!region) return undefined
  const state = region.stateId ? (await loadStates()).find((place) => place.id === region.stateId) : undefined
  if (state?.wikidataId) return state
  return (await loadCountries()).find((place) => place.id === region.countryId)
}
