/** Browsers must treat a response as the type it says (static files get this from public/_headers). */
export const NO_SNIFF = { 'X-Content-Type-Options': 'nosniff' }

/** A JSON response that is never cached: errors and per-person data. */
export function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...NO_SNIFF },
  })
}
