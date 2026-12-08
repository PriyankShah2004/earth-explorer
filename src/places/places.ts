/** A country, territory, state or province that has a label on the globe. */
export type Place = CountryPlace | StatePlace

interface BasePlace {
  id: string
  name: string
  /** Wikidata ID (e.g. "Q30"): the key for fetching descriptions and more info later. */
  wikidataId?: string
  longitude: number
  latitude: number
  /** Natural Earth's label zoom level: higher means the label only shows when zoomed further in. */
  minLabel: number
}

export interface CountryPlace extends BasePlace {
  kind: 'country'
  formalName?: string
  /** Set only for clear-cut dependencies, e.g. Greenland → Denmark. */
  territoryOf?: string
  continent?: string
  subregion?: string
  population?: number
  populationYear?: number
}

export interface StatePlace extends BasePlace {
  kind: 'state'
  /** E.g. "State", "Province", "Prefecture". */
  type?: string
  country: string
}

// Short keys as written by scripts/build-places.mjs.
interface RawCountry {
  id: string
  n: string
  f?: string
  o?: string
  ct?: string
  sr?: string
  p?: number
  py?: number
  w?: string
  x: number
  y: number
  m: number
}

interface RawState {
  id: string
  n: string
  t?: string
  c: string
  w?: string
  x: number
  y: number
  m: number
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`)
  return response.json() as Promise<T>
}

export async function loadCountries(): Promise<CountryPlace[]> {
  const raw = await fetchJson<RawCountry[]>('data/country-places.json')
  return raw.map((r) => ({
    kind: 'country',
    id: r.id,
    name: r.n,
    formalName: r.f,
    territoryOf: r.o,
    continent: r.ct,
    subregion: r.sr,
    population: r.p,
    populationYear: r.py,
    wikidataId: r.w,
    longitude: r.x,
    latitude: r.y,
    minLabel: r.m,
  }))
}

export async function loadStates(): Promise<StatePlace[]> {
  const raw = await fetchJson<RawState[]>('data/state-places.json')
  return raw.map((r) => ({
    kind: 'state',
    id: r.id,
    name: r.n,
    type: r.t,
    country: r.c,
    wikidataId: r.w,
    longitude: r.x,
    latitude: r.y,
    minLabel: r.m,
  }))
}
