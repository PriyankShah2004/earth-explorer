/**
 * Rich details for the place sidebar. Asks our Cloudflare Worker (worker/index.ts) first, which
 * answers from its cache in one request; if that fails (e.g. under `npm run dev`, which has no
 * Worker), gathers them straight from Wikidata and Wikipedia in the browser instead.
 */
import { fetchJson } from '../fetchJson'
import { DETAILS_FORMAT, fetchPlaceDetails, type AttractionsFile, type PlaceDetails, type PlaceKind } from './details-source'

export type { Attraction, Fact, PlaceDetails, Photo, PlaceKind } from './details-source'

/** Longer than the Worker allows its own requests, so this only covers a stuck connection. */
const WORKER_TIMEOUT_MS = 25_000

const cache = new Map<string, Promise<PlaceDetails>>()

export function loadPlaceDetails(wikidataId: string, kind: PlaceKind): Promise<PlaceDetails> {
  // A few places are both, e.g. a territory that Natural Earth also lists as a state.
  const key = `${kind}:${wikidataId}`
  let details = cache.get(key)
  if (!details) {
    // The Worker only keeps countries and states: any place in Wikidata could be opened, and
    // caching them all would use up the free plan's daily writes.
    details =
      kind === 'place'
        ? fetchPlaceDetails(wikidataId, kind, { attractions: {} })
        : fromWorker(wikidataId, kind).catch(() => inBrowser(wikidataId, kind))
    details.catch(() => cache.delete(key))
    cache.set(key, details)
  }
  return details
}

async function fromWorker(wikidataId: string, kind: PlaceKind): Promise<PlaceDetails> {
  const response = await fetch(`/api/place/${wikidataId}?kind=${kind}&v=${DETAILS_FORMAT}`, { signal: AbortSignal.timeout(WORKER_TIMEOUT_MS) })
  // Without the Worker the request falls through to the app's index.html.
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(`Place API unavailable (${response.status})`)
  }
  return response.json() as Promise<PlaceDetails>
}

let attractions: Promise<AttractionsFile> | undefined

async function inBrowser(wikidataId: string, kind: PlaceKind): Promise<PlaceDetails> {
  attractions ??= fetchJson<AttractionsFile>('/data/attractions.json').catch(() => {
    // Show the place without its attractions, and try the file again for the next one.
    attractions = undefined
    return {}
  })
  return fetchPlaceDetails(wikidataId, kind, { attractions: await attractions })
}
