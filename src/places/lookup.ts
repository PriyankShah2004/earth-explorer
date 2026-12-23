import { naturalArea } from './areas'
import { loadCountries, loadStates, type Place } from './places'
import { regionAt, type Bounds } from './regions'

/** A saved place or search result: a country, a state, or any other place with a location. */
interface Located {
  kind: string
  placeId: string
  name: string
  longitude: number
  latitude: number
}

/** A place ready to open, with how far it stretches when it has an outline to fit on screen. */
export interface Opened {
  place: Place
  bounds?: Bounds
}

/** The place to open for a saved place or search result; undefined for a country or state we don't have. */
export async function placeToOpen({ kind, placeId, name, longitude, latitude }: Located): Promise<Opened | undefined> {
  if (kind === 'country' || kind === 'state') {
    const places: Place[] = await (kind === 'country' ? loadCountries() : loadStates())
    const place = places.find((place) => place.wikidataId === placeId)
    return place && { place }
  }
  // The outline and the line above the name are extras: without them the place still opens.
  const area = await naturalArea(placeId).catch((error) => {
    console.error('Could not load the outlines of natural areas', error)
    return undefined
  })
  const label = area?.type ?? (await regionName(longitude, latitude).catch(() => undefined))
  const place: Place = { kind: 'place', id: placeId, wikidataId: placeId, name, label, longitude, latitude }
  return { place, bounds: area?.bounds }
}

/** Where a point is, e.g. "Tuscany, Italy"; undefined at sea. */
async function regionName(longitude: number, latitude: number): Promise<string | undefined> {
  const region = await regionAt(longitude, latitude)
  if (!region) return undefined
  const [countries, states] = await Promise.all([loadCountries(), loadStates()])
  const state = region.stateId && states.find((place) => place.id === region.stateId)?.name
  const country = countries.find((place) => place.id === region.countryId)?.name
  return [state, country].filter((name, i, all) => name && all.indexOf(name) === i).join(', ') || undefined
}
