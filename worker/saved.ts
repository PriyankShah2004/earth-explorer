/**
 * Saved places: GET /api/saved, PUT and DELETE /api/saved/:wikidataId, and removing everything
 * when an account is deleted. Every query is limited to the signed-in person's own rows; the user
 * ID comes from their verified sign-in (auth.ts), never from the request.
 */
import { json } from './http.ts'

export type SavedKind = 'country' | 'state' | 'attraction'

export interface SavedPlace {
  placeId: string
  kind: SavedKind
  name: string
  longitude: number
  latitude: number
  savedAt: string
}

/** Plenty for a person, and a ceiling on what one account can store. */
export const MAX_SAVED = 500
const MAX_BODY_BYTES = 2_000
const KINDS = new Set<string>(['country', 'state', 'attraction'])
const COLUMNS = 'place_id AS placeId, kind, name, longitude, latitude, created_at AS savedAt'

export async function listSaved(db: D1Database, userId: string): Promise<Response> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM saved_places WHERE user_id = ? ORDER BY created_at DESC`)
    .bind(userId)
    .all<SavedPlace>()
  return json({ places: results })
}

export async function savePlace(request: Request, db: D1Database, userId: string, placeId: string): Promise<Response> {
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return json({ error: 'Request too large' }, 413)
  const place = parsePlace(placeId, parseJson(text))
  if (!place) return json({ error: 'Not a valid place' }, 400)

  const usage = await db
    .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(place_id = ?), 0) AS already FROM saved_places WHERE user_id = ?')
    .bind(placeId, userId)
    .first<{ count: number; already: number }>()
  if (!usage?.already && (usage?.count ?? 0) >= MAX_SAVED) {
    return json({ error: `You can save up to ${MAX_SAVED} places` }, 409)
  }

  // Saving again keeps the original date and refreshes the name.
  const saved = await db
    .prepare(
      `INSERT INTO saved_places (user_id, place_id, kind, name, longitude, latitude) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, place_id) DO UPDATE SET name = excluded.name
       RETURNING ${COLUMNS}`,
    )
    .bind(userId, place.placeId, place.kind, place.name, place.longitude, place.latitude)
    .first<SavedPlace>()
  return json({ place: saved })
}

export async function unsavePlace(db: D1Database, userId: string, placeId: string): Promise<Response> {
  await db.prepare('DELETE FROM saved_places WHERE user_id = ? AND place_id = ?').bind(userId, placeId).run()
  return json({ removed: placeId })
}

/** Everything stored for a person, for when they delete their account. */
export async function deleteUserData(db: D1Database, userId: string): Promise<Response> {
  const { meta } = await db.prepare('DELETE FROM saved_places WHERE user_id = ?').bind(userId).run()
  return json({ removed: meta.changes })
}

/** The place in a save request, or undefined if anything about it is wrong. */
export function parsePlace(placeId: string, body: unknown): Omit<SavedPlace, 'savedAt'> | undefined {
  if (!/^Q[1-9]\d{0,11}$/.test(placeId) || typeof body !== 'object' || body === null) return undefined
  const { kind, name, longitude, latitude } = body as Record<string, unknown>
  if (typeof kind !== 'string' || !KINDS.has(kind)) return undefined
  if (typeof name !== 'string' || !name.trim() || name.length > 200) return undefined
  if (!isCoordinate(longitude, 180) || !isCoordinate(latitude, 90)) return undefined
  return { placeId, kind: kind as SavedKind, name: name.trim(), longitude, latitude }
}

const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
