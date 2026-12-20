/**
 * Gathers the rich details for the place sidebar:
 * - facts, flag, banner photo and neighbours from Wikidata (CC0),
 * - summary and section text from English Wikipedia (CC BY-SA 4.0),
 * - the most visited places, from public/data/attractions.json (built from Wikidata).
 *
 * Runs both in the Cloudflare Worker (worker/index.ts, which caches the result) and in the
 * browser as a fallback, so it may only use APIs that both have: no DOM.
 */

export interface Fact {
  label: string
  value: string
  /** Year the figure refers to, e.g. a population estimate. */
  year?: number
}

export interface Photo {
  url: string
  /** Commons page for the file, where its full credit and license are. */
  pageUrl: string
  credit?: string
  license?: string
}

export interface Attraction {
  id: string
  name: string
  imageUrl?: string
  /** Missing when the place is listed for being famous, in countries without visitor counts. */
  visitorsPerYear?: number
  /** Year of the visitor count, when Wikidata gives one. */
  year?: number
}

export interface PlaceDetails {
  wikipediaTitle?: string
  wikipediaUrl?: string
  description?: string
  banner?: Photo
  flagUrl?: string
  locatorMapUrl?: string
  /** Wikipedia's lead section, as paragraphs. */
  summary: string[]
  quickFacts: Fact[]
  stats: Fact[]
  history: string[]
  geography: string[]
  economy: string[]
  culture: string[]
  cuisine: string[]
  neighbours: string[]
  highestPoint?: string
  languages: string[]
  /** Most visited first, or most famous first where there are no visitor counts. */
  attractions: Attraction[]
}

export type PlaceKind = 'country' | 'state'

/** public/data/attractions.json: place Wikidata ID → [ID, name, Commons image or null, visitors or null, year or null]. */
export type AttractionsFile = Record<string, [string, string, string | null, number | null, number | null][]>

export interface SourceOptions {
  /** The most visited places for every place (public/data/attractions.json). */
  attractions: AttractionsFile
  /** Extra request headers, e.g. the User-Agent Wikimedia asks servers to send. */
  headers?: Record<string, string>
}

/** Loads one JSON document; the options' headers are added to every request. */
type Get = <T>(url: string) => Promise<T>

// --- Wikidata ---------------------------------------------------------------------------------

interface Snak {
  datavalue?: { type: string; value: unknown }
}
interface Claim {
  mainsnak: Snak
  rank: 'preferred' | 'normal' | 'deprecated'
  qualifiers?: Record<string, Snak[]>
}
interface Entity {
  claims: Record<string, Claim[]>
  descriptions?: { en?: { value: string } }
  labels?: { en?: { value: string } }
  sitelinks?: { enwiki?: { title: string } }
}
type Quantity = { amount: string; unit: string }
type Time = { time: string; precision: number }

const getter =
  (headers?: Record<string, string>): Get =>
  async <T>(url: string) => {
    const response = await fetch(url, { headers })
    if (!response.ok) throw new Error(`Request failed (${response.status}): ${url}`)
    return response.json() as Promise<T>
  }

const wikidataApi = (params: Record<string, string>) =>
  `https://www.wikidata.org/w/api.php?${new URLSearchParams({ ...params, format: 'json', origin: '*' })}`

async function fetchEntities(get: Get, ids: string[], props: string): Promise<Record<string, Entity>> {
  const entities: Record<string, Entity> = {}
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const result = await get<{ entities: Record<string, Entity> }>(
      wikidataApi({ action: 'wbgetentities', ids: batch.join('|'), props, languages: 'en', sitefilter: 'enwiki' }),
    )
    Object.assign(entities, result.entities)
  }
  return entities
}

/**
 * The statements Wikidata considers current: the preferred ones if any are marked, otherwise all
 * normal ones, newest first when they carry a "point in time" (e.g. yearly population figures).
 */
function best(entity: Entity, property: string): Claim[] {
  const claims = (entity.claims[property] ?? []).filter((claim) => claim.rank !== 'deprecated' && claim.mainsnak.datavalue)
  const preferred = claims.filter((claim) => claim.rank === 'preferred')
  const chosen = preferred.length ? preferred : claims
  return [...chosen].sort((a, b) => (yearOf(b) ?? 0) - (yearOf(a) ?? 0))
}

function yearOf(claim: Claim): number | undefined {
  const time = claim.qualifiers?.P585?.[0]?.datavalue?.value as Time | undefined
  return time ? Number.parseInt(time.time.slice(1, 5), 10) : undefined
}

const itemId = (claim: Claim) => (claim.mainsnak.datavalue?.value as { id?: string } | undefined)?.id
const stringValue = (claim: Claim) => claim.mainsnak.datavalue?.value as string
const quantity = (claim: Claim) => claim.mainsnak.datavalue?.value as Quantity
const commonsUrl = (file: string, width: number) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`

// Item-valued properties whose labels we need. P = property, used in quick facts and stats.
const ITEM_PROPERTIES = ['P36', 'P37', 'P38', 'P122', 'P35', 'P6', 'P610', 'P421', 'P47', 'P85', 'P1622', 'P78']

const numberFormat = new Intl.NumberFormat('en-US')
const compactMoney = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export async function fetchPlaceDetails(
  wikidataId: string,
  kind: PlaceKind,
  { attractions, headers }: SourceOptions,
): Promise<PlaceDetails> {
  const get = getter(headers)
  const entities = await fetchEntities(get, [wikidataId], 'claims|descriptions|sitelinks')
  const entity = entities[wikidataId]
  if (!entity?.claims) throw new Error(`No Wikidata item ${wikidataId}`)
  const title = entity.sitelinks?.enwiki?.title

  // Labels for everything the facts point to (capital, currency, neighbours, …).
  const referenced = new Set<string>()
  for (const property of ITEM_PROPERTIES) {
    for (const claim of best(entity, property)) {
      const id = itemId(claim)
      if (id) referenced.add(id)
    }
  }

  const bannerClaim = best(entity, 'P948')[0]
  const bannerFile = bannerClaim && stringValue(bannerClaim)
  const [labelEntities, article, banner] = await Promise.all([
    fetchEntities(get, [...referenced], 'labels'),
    title ? fetchArticle(get, title) : Promise.resolve(undefined),
    bannerFile ? fetchPhoto(get, bannerFile, 900).catch(() => undefined) : Promise.resolve(undefined),
  ])
  const label = (claim: Claim) => labelEntities[itemId(claim) ?? '']?.labels?.en?.value
  const labels = (property: string, filter: (text: string) => boolean = () => true) =>
    best(entity, property)
      .map(label)
      .filter((text): text is string => !!text && filter(text))

  // Figures.
  const figure = (property: string) => {
    const claim = best(entity, property)[0]
    return claim ? { amount: Number(quantity(claim).amount), year: yearOf(claim) } : undefined
  }
  const population = figure('P1082')
  const area = figure('P2046')
  const gdp = figure('P2131')
  const gdpPerPerson = figure('P2132')
  const hdi = figure('P1081')
  const lifeExpectancy = figure('P2250')
  // Some places list several founding dates (the US: 1776 independence, 1784 treaty ratified); use the earliest.
  const inception = best(entity, 'P571')
    .map((claim) => claim.mainsnak.datavalue?.value as Time)
    .sort((a, b) => a.time.localeCompare(b.time))[0]

  const facts = {
    capital: labels('P36')[0],
    population: population && {
      label: 'Population',
      value: numberFormat.format(population.amount),
      year: population.year,
    },
    area: area && { label: 'Area', value: `${numberFormat.format(Math.round(area.amount))} km²` },
    density: population &&
      area && { label: 'Density', value: `${numberFormat.format(Math.round(population.amount / area.amount))} per km²` },
    // A long list means Wikidata is listing languages of outlying territories (the US has no
    // federal official language), which would mislead in a summary.
    languages: labels('P37').length <= 3 ? labels('P37') : [],
    // Time zones are listed both by name and by tz database id (America/New_York); keep the names.
    timeZones: summarizeTimeZones(labels('P421', (text) => !text.includes('/'))),
    highestPoint: labels('P610')[0],
    motto: best(entity, 'P1451')
      .map((claim) => claim.mainsnak.datavalue?.value as { text: string; language: string })
      .find((motto) => motto.language === 'en')?.text,
    nickname: best(entity, 'P1449')
      .map((claim) => claim.mainsnak.datavalue?.value as { text: string; language: string })
      .find((name) => name.language === 'en')?.text,
  }

  const quickFacts: Fact[] = [
    facts.capital && { label: 'Capital', value: facts.capital },
    facts.population,
    facts.area,
    facts.languages.length && { label: facts.languages.length > 1 ? 'Languages' : 'Language', value: facts.languages.join(', ') },
    facts.nickname && { label: 'Nickname', value: facts.nickname },
  ].filter(Boolean) as Fact[]

  const stat = (label: string, value: string | undefined, year?: number): Fact | undefined =>
    value ? { label, value, year } : undefined
  const stats = [
    facts.population,
    facts.area,
    facts.density,
    stat('Capital', facts.capital),
    kind === 'country' && gdp && stat('GDP', `US$${compactMoney.format(gdp.amount)}`, gdp.year),
    kind === 'country' &&
      gdpPerPerson &&
      stat('GDP per person', `US$${numberFormat.format(Math.round(gdpPerPerson.amount))}`, gdpPerPerson.year),
    kind === 'country' && hdi && stat('Human Development Index', hdi.amount.toFixed(3), hdi.year),
    lifeExpectancy && stat('Life expectancy', `${Math.round(lifeExpectancy.amount)} years`, lifeExpectancy.year),
    stat('Currency', labels('P38')[0]),
    stat('Government', labels('P122').join(', ')),
    stat('Head of state', labels('P35')[0]),
    stat(kind === 'state' ? 'Governor' : 'Head of government', labels('P6')[0]),
    inception && stat(kind === 'state' ? 'Statehood' : 'Founded', formatTime(inception)),
    stat(facts.timeZones.includes(',') || facts.timeZones.includes('zones') ? 'Time zones' : 'Time zone', facts.timeZones),
    stat('Highest point', facts.highestPoint),
    kind === 'country' && stat('Calling code', best(entity, 'P474').map(stringValue)[0]),
    kind === 'country' && stat('Internet domain', labels('P78')[0]),
    kind === 'country' && stat('Drives on the', labels('P1622')[0]?.replace(/-hand traffic$/, '')),
    stat('Anthem', labels('P85')[0]),
    stat('Motto', facts.motto),
  ].filter(Boolean) as Fact[]

  const flagFile = best(entity, 'P41')[0]
  const locatorFile = best(entity, 'P242')[0]

  return {
    wikipediaTitle: title,
    wikipediaUrl: title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}` : undefined,
    description: entity.descriptions?.en?.value,
    banner,
    flagUrl: flagFile && commonsUrl(stringValue(flagFile), 96),
    locatorMapUrl: locatorFile && commonsUrl(stringValue(locatorFile), 480),
    summary: article ? paragraphs(article.intro, 3) : [],
    quickFacts,
    stats,
    history: article ? paragraphs(article.section('History'), 4) : [],
    geography: article ? paragraphs(article.section('Geography'), 3) : [],
    economy: article ? paragraphs(article.section('Economy'), 2) : [],
    culture: article ? paragraphs(article.section('Culture'), 3) : [],
    cuisine: article ? paragraphs(article.section('Cuisine'), 2) : [],
    neighbours: labels('P47'),
    highestPoint: facts.highestPoint,
    languages: facts.languages,
    attractions: (attractions[wikidataId] ?? []).map(([id, name, image, visitors, year]) => ({
      id,
      name,
      imageUrl: image ? commonsUrl(image, 240) : undefined,
      visitorsPerYear: visitors ?? undefined,
      year: year ?? undefined,
    })),
  }
}

/** Up to three zone names as they are; more than that as a count and the UTC range. */
function summarizeTimeZones(zones: string[]): string {
  if (zones.length <= 3) return zones.join(', ')
  const offsets = zones
    .map((zone) => zone.match(/^UTC([+−-])(\d\d):(\d\d)$/))
    .filter((match) => match !== null)
    .map(([, sign, hours, minutes]) => (sign === '+' ? 1 : -1) * (Number(hours) + Number(minutes) / 60))
  const zoneNames = zones.filter((zone) => !zone.startsWith('UTC'))
  const count = Math.max(offsets.length, zoneNames.length)
  if (offsets.length < 2) return `${count} time zones`
  const utc = (offset: number) => `UTC${offset < 0 ? '−' : '+'}${String(Math.abs(offset)).padStart(2, '0')}:00`
  return `${count} time zones, ${utc(Math.min(...offsets))} to ${utc(Math.max(...offsets))}`
}

function formatTime({ time, precision }: Time): string {
  const year = Number.parseInt(time.slice(0, 5), 10)
  // Precision 11 = day, 10 = month, 9 = year.
  if (precision < 11) return String(Math.abs(year))
  const date = new Date(`${time.slice(1, 11)}T00:00:00Z`)
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
}

// --- Wikimedia Commons ------------------------------------------------------------------------

async function fetchPhoto(get: Get, file: string, width: number): Promise<Photo> {
  const params = new URLSearchParams({
    action: 'query',
    titles: `File:${file}`,
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: String(width),
    format: 'json',
    formatversion: '2',
    origin: '*',
  })
  const result = await get<{
    query: {
      pages: {
        imageinfo?: {
          thumburl: string
          descriptionurl: string
          extmetadata?: Record<string, { value: string } | undefined>
        }[]
      }[]
    }
  }>(`https://commons.wikimedia.org/w/api.php?${params}`)
  const info = result.query.pages[0].imageinfo?.[0]
  if (!info) throw new Error(`No image info for ${file}`)
  return {
    url: info.thumburl,
    pageUrl: info.descriptionurl,
    credit: stripHtml(info.extmetadata?.Artist?.value),
    license: info.extmetadata?.LicenseShortName?.value,
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Plain text of a short HTML snippet (photo credits), without DOMParser, which Workers lack. */
function stripHtml(html: string | undefined): string | undefined {
  if (!html) return undefined
  const text = html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? entity
      const code = name[1].toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return String.fromCodePoint(code)
    })
    .replace(/\s+/g, ' ')
    .trim()
  return text || undefined
}

// --- Wikipedia --------------------------------------------------------------------------------

interface Article {
  intro: string
  /**
   * The text of the first section (at any level) whose heading starts with this word, e.g.
   * "Culture" also finds "Culture and society". Includes its subsections.
   */
  section(heading: string): string
}

async function fetchArticle(get: Get, title: string): Promise<Article> {
  const params = new URLSearchParams({
    action: 'query',
    prop: 'extracts',
    explaintext: '1',
    exsectionformat: 'wiki',
    titles: title,
    redirects: '1',
    format: 'json',
    formatversion: '2',
    origin: '*',
  })
  const result = await get<{ query: { pages: { extract?: string }[] } }>(
    `https://en.wikipedia.org/w/api.php?${params}`,
  )
  const text = result.query.pages[0]?.extract ?? ''
  const lines = text.split('\n')
  const headingAt = (line: string) => line.match(/^(=+)\s*(.*?)\s*=+$/)
  const firstHeading = lines.findIndex((line) => headingAt(line))

  return {
    intro: lines.slice(0, firstHeading === -1 ? undefined : firstHeading).join('\n'),
    section(heading) {
      const start = lines.findIndex((line) => headingAt(line)?.[2].toLowerCase().startsWith(heading.toLowerCase()))
      if (start === -1) return ''
      const level = headingAt(lines[start])![1].length
      const body: string[] = []
      for (const line of lines.slice(start + 1)) {
        const match = headingAt(line)
        if (match && match[1].length <= level) break
        if (!match) body.push(line)
      }
      return body.join('\n')
    },
  }
}

/** The first few real paragraphs of some article text (skipping empty lines and stray captions). */
function paragraphs(text: string, count: number): string[] {
  return text
    .split('\n')
    // Plain-text extracts drop pronunciation markup, leaving "( oh-HY-oh)" or "( ; …)".
    .map((line) => line.replace(/\(\s*[;,]?\s*\)/g, '').replace(/\(\s+/g, '(').replace(/\s{2,}/g, ' ').trim())
    .filter((line) => line.length > 80)
    .slice(0, count)
}
