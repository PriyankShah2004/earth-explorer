/**
 * Place search: Wikidata's own autocomplete, with each match's location. Used by the Worker
 * (worker/search.ts) and, under `npm run dev` where there is no Worker, by the browser directly.
 * No DOM here.
 *
 * Two Wikidata requests: wbsearchentities finds the matches (it is built for typing, so "grand can"
 * already finds the Grand Canyon), then one query fetches all their coordinates and how many
 * Wikipedias write about each. Matches without a location (books, films, football teams) are
 * dropped, since there is nowhere on the globe to go.
 *
 * Wikidata's own order can put "Grand Canyon University" above the Grand Canyon, so results are
 * re-ranked: names equal to the search first, then names starting with it, then other matches (such
 * as Arizona, also called "the Grand Canyon State"); within each, the better-known place first.
 */

export type SearchKind = 'country' | 'state' | 'place'

export interface SearchResult {
  id: string
  name: string
  description?: string
  /** A country or state on our globe has its own names and borders; any other place gets a pin. */
  kind: SearchKind
  longitude: number
  latitude: number
}

/** Longest query accepted; place names are far shorter. */
export const MAX_QUERY = 100
/** Matches asked of Wikidata; most have no coordinates, so ask for more than we show. */
const CANDIDATES = 15
const SHOWN = 8
const TIMEOUT_MS = 8_000
const API = 'https://www.wikidata.org/w/api.php'
/** Wikidata only answers other sites' pages with this set; harmless from a server. */
const ANYONE = { origin: '*' }

/** What we know ourselves, by Wikidata ID: the countries and states on our globe, and natural areas. */
export interface KnownPlaces {
  country: Set<string>
  state: Set<string>
  /** Centers [longitude, latitude] of natural areas: Wikidata has no location for many, such as the Andes. */
  areaCenters: Record<string, [number, number] | undefined>
}

interface Candidate {
  id: string
  label?: string
  description?: string
  /** What the search matched: the name itself, or another name such as an alias. */
  match?: { type?: string }
}

interface Point {
  lat: number
  lon: number
  /** Whether this is the place's main location. */
  primary?: boolean
}

interface PagesResponse {
  query?: {
    pages?: { title: string; coordinates?: Point[]; pageprops?: { 'wb-sitelinks'?: string } }[]
  }
}

/** The places matching `query`, best first. `known` tells which IDs are on our globe already. */
export async function searchPlaces(
  query: string,
  known: KnownPlaces,
  headers: Record<string, string> = {},
): Promise<SearchResult[]> {
  const search = new URL(API)
  search.search = new URLSearchParams({
    action: 'wbsearchentities',
    search: query,
    language: 'en',
    uselang: 'en',
    type: 'item',
    limit: String(CANDIDATES),
    format: 'json',
    ...ANYONE,
  }).toString()
  const found = await wikidata<{ search?: Candidate[] }>(search, headers)
  const candidates = (found.search ?? []).filter((item) => /^Q\d+$/.test(item.id))
  if (!candidates.length) return []

  const where = new URL(API)
  where.search = new URLSearchParams({
    action: 'query',
    prop: 'coordinates|pageprops',
    ppprop: 'wb-sitelinks',
    coprimary: 'all',
    colimit: 'max',
    titles: candidates.map((item) => item.id).join('|'),
    format: 'json',
    formatversion: '2',
    ...ANYONE,
  }).toString()
  const pages = await wikidata<PagesResponse>(where, headers)
  const located = new Map<string, { lat: number; lon: number; articles: number }>()
  for (const page of pages.query?.pages ?? []) {
    const center = known.areaCenters[page.title]
    // Rivers have no main location, only two equal ones: the source and the mouth. Either is on
    // the river, while the point halfway between them often is not.
    const points = page.coordinates ?? []
    const at =
      points.find((point) => point.primary) ?? (center && { lon: center[0], lat: center[1] }) ?? points[0]
    if (at) located.set(page.title, { lat: at.lat, lon: at.lon, articles: Number(page.pageprops?.['wb-sitelinks']) || 0 })
  }

  const wanted = normalize(query)
  const ranked: (SearchResult & { tier: number; articles: number })[] = []
  for (const { id, label, description, match } of candidates) {
    const at = located.get(id)
    if (!at || !label) continue
    const name = normalize(label)
    const byName = !match || match.type === 'label'
    const tier = byName && name === wanted ? 0 : byName && name.startsWith(wanted) ? 1 : 2
    const kind: SearchKind = known.country.has(id) ? 'country' : known.state.has(id) ? 'state' : 'place'
    ranked.push({ id, name: label, description, kind, longitude: at.lon, latitude: at.lat, tier, articles: at.articles })
  }
  // Array sort is stable: ties keep Wikidata's order.
  ranked.sort((a, b) => a.tier - b.tier || b.articles - a.articles)
  return ranked.slice(0, SHOWN).map(({ tier: _tier, articles: _articles, ...result }) => result)
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

async function wikidata<T>(url: URL, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Wikidata answered ${response.status}`)
  const body = (await response.json()) as T & { error?: { code?: string } }
  // Wikidata reports its own errors with status 200; without this they would look like "no results".
  if (body.error) throw new Error(`Wikidata answered with an error: ${body.error.code}`)
  return body
}
