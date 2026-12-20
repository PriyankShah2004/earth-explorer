/**
 * The site's Cloudflare Worker. Static files are served by Cloudflare straight from dist/;
 * only /api/* requests reach this code (see run_worker_first in wrangler.jsonc).
 *
 * GET /api/place/:wikidataId?kind=country|state
 *   The sidebar's details for a place, gathered from Wikidata and Wikipedia in one response and
 *   kept in Workers KV for a week, so most opens skip the 4-5 Wikimedia requests entirely.
 *   KV rather than the Cache API, because the Cache API does nothing on workers.dev addresses.
 *
 * GET /api/me
 *   The signed-in user's ID, from the Firebase token in the Authorization header; 401 without one.
 */
import { signedInUser } from './auth'
import { fetchPlaceDetails, type AttractionsFile, type PlaceKind } from '../src/places/details-source'

interface Env {
  ASSETS: Fetcher
  PLACE_CACHE: KVNamespace
  /** The Firebase project whose sign-ins are accepted; without it nobody counts as signed in. */
  FIREBASE_PROJECT_ID?: string
}

const CACHE_SECONDS = 7 * 24 * 60 * 60
/** Bump when PlaceDetails or attractions.json changes, so older cached copies are ignored. */
const CACHE_FORMAT = 2
/** Wikimedia asks servers to identify themselves with a way to reach the operator. */
const WIKIMEDIA_HEADERS = { 'User-Agent': 'earth-explorer/1.0 (https://github.com/PriyankShah2004/earth-explorer)' }

export default {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api/me') return me(request, env)
    const place = url.pathname.match(/^\/api\/place\/(Q[1-9]\d{0,11})$/)
    if (!place) return json({ error: 'Not found' }, 404)
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405)
    const kind = url.searchParams.get('kind')
    if (kind !== 'country' && kind !== 'state') return json({ error: 'kind must be country or state' }, 400)
    return placeDetails(place[1], kind, request, env, context)
  },
}

async function me(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405)
  const userId = await signedInUser(request, env.FIREBASE_PROJECT_ID)
  return userId ? json({ id: userId }, 200) : json({ error: 'Not signed in' }, 401)
}

async function placeDetails(
  wikidataId: string,
  kind: PlaceKind,
  request: Request,
  env: Env,
  context: ExecutionContext,
): Promise<Response> {
  const key = `place:${CACHE_FORMAT}:${kind}:${wikidataId}`
  const cached = await env.PLACE_CACHE.get(key).catch(() => null)
  if (cached) return jsonText(cached, 'HIT')

  try {
    const details = await fetchPlaceDetails(wikidataId, kind, {
      attractions: await loadAttractions(env, request),
      headers: WIKIMEDIA_HEADERS,
    })
    const body = JSON.stringify(details)
    // A failed write (e.g. the free plan's daily write limit) only means the next open is a miss.
    context.waitUntil(env.PLACE_CACHE.put(key, body, { expirationTtl: CACHE_SECONDS }).catch(() => {}))
    return jsonText(body, 'MISS')
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Lookup failed' }, 502)
  }
}

let attractions: Promise<AttractionsFile> | undefined

/** The prebuilt most-visited list, read once per Worker instance from the site's own files. */
function loadAttractions(env: Env, request: Request): Promise<AttractionsFile> {
  attractions ??= env.ASSETS.fetch(new URL('/data/attractions.json', request.url)).then((response) => {
    if (!response.ok) throw new Error(`attractions.json: ${response.status}`)
    return response.json() as Promise<AttractionsFile>
  })
  attractions.catch(() => (attractions = undefined))
  return attractions
}

function jsonText(body: string, cache: 'HIT' | 'MISS'): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Browsers may reuse it for an hour; the KV copy is what's shared between visitors.
      'Cache-Control': 'public, max-age=3600',
      'X-Cache': cache,
    },
  })
}

function json(value: unknown, status: number): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
