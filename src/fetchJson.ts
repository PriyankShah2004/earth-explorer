/** Loads one JSON file or API response, failing on an HTTP error. */
export async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`)
  return response.json() as Promise<T>
}
