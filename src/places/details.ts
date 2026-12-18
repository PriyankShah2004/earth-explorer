/**
 * Rich details for the place sidebar. Asks our Cloudflare Worker (worker/index.ts) first, which
 * answers from its cache in one request; if that fails (e.g. under `npm run dev`, which has no
 * Worker), gathers them straight from Wikidata and Wikipedia in the browser instead.
 */
import { fetchPlaceDetails, type AttractionsFile, type PlaceDetails, type PlaceKind } from './details-source'

export type { Attraction, Fact, PlaceDetails, Photo, PlaceKind } from './details-source'

/** Places with the rich sidebar while it's a preview: the United States and Ohio. */
const DETAILS_PREVIEW_IDS = new Set(['Q30', 'Q1397'])

/**
 * Opening the site with `?preview=all` shows the rich sidebar for every place, to try it out
 * before it's rolled out. Unlisted: ordinary visitors only see it for the places above.
 */
const PREVIEW_ALL = new URLSearchParams(window.location.search).get('preview') === 'all'

export const hasRichDetails = (wikidataId: string) => PREVIEW_ALL || DETAILS_PREVIEW_IDS.has(wikidataId)

const cache = new Map<string, Promise<PlaceDetails>>()

export function loadPlaceDetails(wikidataId: string, kind: PlaceKind): Promise<PlaceDetails> {
  let details = cache.get(wikidataId)
  if (!details) {
    details = fromWorker(wikidataId, kind).catch(() => inBrowser(wikidataId, kind))
    details.catch(() => cache.delete(wikidataId))
    cache.set(wikidataId, details)
  }
  return details
}

async function fromWorker(wikidataId: string, kind: PlaceKind): Promise<PlaceDetails> {
  const response = await fetch(`/api/place/${wikidataId}?kind=${kind}`)
  // Without the Worker the request falls through to the app's index.html.
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(`Place API unavailable (${response.status})`)
  }
  return response.json() as Promise<PlaceDetails>
}

let attractions: Promise<AttractionsFile> | undefined

async function inBrowser(wikidataId: string, kind: PlaceKind): Promise<PlaceDetails> {
  attractions ??= fetch('data/attractions.json')
    .then((response) => (response.ok ? (response.json() as Promise<AttractionsFile>) : {}))
    .catch(() => ({}))
  return fetchPlaceDetails(wikidataId, kind, { attractions: await attractions })
}
