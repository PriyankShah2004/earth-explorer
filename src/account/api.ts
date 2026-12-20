/** Calls our Worker's API as the signed-in person. Throws when signed out or on any failure. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { idToken } = await import('./firebase')
  const token = await idToken()
  if (!token) throw new Error('Not signed in')
  const response = await fetch(path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: AbortSignal.timeout(15_000),
  })
  // Without the Worker (`npm run dev`) the request falls through to the app's index.html.
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(`${init.method ?? 'GET'} ${path} failed (${response.status})`)
  }
  return response.json() as Promise<T>
}
