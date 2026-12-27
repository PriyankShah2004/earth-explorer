import { fetchJson } from '../fetchJson'

/** Anything that opens in the sidebar. Only countries and states have clickable names on the globe. */
export type Place = CountryPlace | StatePlace | OtherPlace

interface BasePlace {
  id: string
  name: string
  /** Wikidata ID (e.g. "Q30"): the key for fetching descriptions and more info later. */
  wikidataId?: string
  longitude: number
  latitude: number
}

interface LabeledPlace extends BasePlace {
  /** Natural Earth's label zoom level: higher means the label only shows when zoomed further in. */
  minLabel: number
}

export interface CountryPlace extends LabeledPlace {
  kind: 'country'
  formalName?: string
  /** Set only for clear-cut dependencies, e.g. Greenland → Denmark. */
  territoryOf?: string
  continent?: string
  subregion?: string
  population?: number
  populationYear?: number
}

export interface StatePlace extends LabeledPlace {
  kind: 'state'
  /** E.g. "State", "Province", "Prefecture". */
  type?: string
  country: string
  /** How far north and south of its label point the state reaches, in degrees. */
  roomNorth?: number
  roomSouth?: number
}

/** Any other place, opened from search or the saved places: the Alps, Yosemite, the Eiffel Tower. */
export interface OtherPlace extends BasePlace {
  kind: 'place'
  /** What it is ("Mountains") when it has an outline (areas.ts), or else where it is ("Tuscany, Italy"). */
  label?: string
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
  u?: number
  d?: number
  m: number
}

let countries: Promise<CountryPlace[]> | undefined
let states: Promise<StatePlace[]> | undefined

/** Every country and territory; loaded once and shared (the labels and saved places both use it). */
export function loadCountries(): Promise<CountryPlace[]> {
  countries ??= fetchJson<RawCountry[]>('/data/country-places.json').then(expandCountries)
  countries.catch(() => (countries = undefined))
  return countries
}

/** Every state and province; loaded once and shared. */
export function loadStates(): Promise<StatePlace[]> {
  states ??= fetchJson<RawState[]>('/data/state-places.json').then(expandStates)
  states.catch(() => (states = undefined))
  return states
}

function expandCountries(raw: RawCountry[]): CountryPlace[] {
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

function expandStates(raw: RawState[]): StatePlace[] {
  return raw.map((r) => ({
    kind: 'state',
    id: r.id,
    name: r.n,
    type: r.t,
    country: r.c,
    wikidataId: r.w,
    longitude: r.x,
    latitude: r.y,
    roomNorth: r.u,
    roomSouth: r.d,
    minLabel: r.m,
  }))
}

/** A city or town: labelled on the globe, not (yet) clickable. */
export interface City {
  kind: 'city'
  name: string
  /** Wikidata ID, for opening city details later. */
  wikidataId?: string
  /** A national capital. */
  capital: boolean
  longitude: number
  latitude: number
  /** Natural Earth's web-map zoom level from which it is labelled. */
  minLabel: number
}

interface RawCity {
  n: string
  k?: 1
  w?: string
  x: number
  y: number
  m: number
}

let cities: Promise<City[]> | undefined

/** Every city and town Natural Earth lists (about 7,300); loaded once, when first zoomed in. */
export function loadCities(): Promise<City[]> {
  cities ??= fetchJson<RawCity[]>('/data/city-places.json').then((raw) =>
    raw.map((r) => ({
      kind: 'city',
      name: r.n,
      wikidataId: r.w,
      capital: r.k === 1,
      longitude: r.x,
      latitude: r.y,
      minLabel: r.m,
    })),
  )
  cities.catch(() => (cities = undefined))
  return cities
}
