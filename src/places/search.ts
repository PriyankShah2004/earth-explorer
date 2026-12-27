/**
 * Search for the search box. Asks our Worker (worker/search.ts); if that fails (e.g. under
 * `npm run dev`, which has no Worker), asks Wikidata straight from the browser instead.
 */
import { areaCenters } from './areas'
import { loadCountries, loadStates } from './places'
import { searchPlaces, type KnownPlaces, type SearchResult } from './search-source'
import trails from './trails.json'

export type { SearchKind, SearchResult } from './search-source'

const WORKER_TIMEOUT_MS = 12_000

const cache = new Map<string, Promise<SearchResult[]>>()

/** Places matching `query`, best first. Repeated queries are answered from memory. */
export function search(query: string): Promise<SearchResult[]> {
  const key = query.trim().replace(/\s+/g, ' ').toLowerCase()
  let results = cache.get(key)
  if (!results) {
    results = fromWorker(key).catch(() => inBrowser(key))
    results.catch(() => cache.delete(key))
    cache.set(key, results)
  }
  return results
}

async function fromWorker(query: string): Promise<SearchResult[]> {
  // Browsers keep answers for a day; the version makes each release ask again, so fixes show at once.
  const response = await fetch(`/api/search?q=${encodeURIComponent(query)}&v=${__APP_VERSION__}`, {
    signal: AbortSignal.timeout(WORKER_TIMEOUT_MS),
  })
  // Without the Worker the request falls through to the app's index.html.
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(`Search API unavailable (${response.status})`)
  }
  return ((await response.json()) as { results: SearchResult[] }).results
}

let known: Promise<KnownPlaces> | undefined

async function inBrowser(query: string): Promise<SearchResult[]> {
  known ??= Promise.all([loadCountries(), loadStates(), areaCenters()]).then(([countries, states, areaCenters]) => ({
    areaCenters,
    trails,
    country: new Set(countries.flatMap((place) => place.wikidataId ?? [])),
    state: new Set(states.flatMap((place) => place.wikidataId ?? [])),
  }))
  known.catch(() => (known = undefined))
  return searchPlaces(query, await known)
}
