/** GET /api/search?q=…: places matching a name, for the search box (src/places/search-source.ts). */
import { MAX_QUERY, searchPlaces, type KnownPlaces } from '../src/places/search-source.ts'
import { json, NO_SNIFF } from './http.ts'

export async function searchResponse(url: URL, known: KnownPlaces, headers: Record<string, string>): Promise<Response> {
  const query = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ')
  if (!query) return json({ error: 'Type something to search for' }, 400)
  if (query.length > MAX_QUERY) return json({ error: 'Search is too long' }, 400)
  try {
    const results = await searchPlaces(query, known, headers)
    return new Response(JSON.stringify({ results }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        // Not kept in KV: typing makes many different queries, and the free plan's daily KV writes
        // are better spent on place details. Browsers may reuse an answer for a day, but not an
        // empty one: it may be a passing problem.
        'Cache-Control': results.length ? 'public, max-age=86400' : 'no-store',
        ...NO_SNIFF,
      },
    })
  } catch (error) {
    console.error(`Search for "${query}" failed`, error)
    return json({ error: 'Search is not working right now. Please try again.' }, 502)
  }
}
