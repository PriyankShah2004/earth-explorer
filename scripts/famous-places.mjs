// Famous places for countries where Wikidata has no visitor counts, used by build-attractions.mjs.
//
// "Famous" = has a Wikipedia article in many languages (Wikidata's sitelink count). Uses
// Wikidata's search API (a fraction of a second per country); the SPARQL query service that the
// visitor counts come from times out on this question.

const MIN_LANGUAGES = 5
const PARALLEL = 2
/** Looked up per country, so that enough are left after dropping towns and places without an article. */
const CANDIDATES = 25

/** Kinds of places people travel to see, in groups small enough for one search each. */
const TYPE_GROUPS = [
  // attraction, monument, archaeological site, memorials, statue, historic site, ancient city, pyramid, wall, mausoleum, city gate, square
  'Q570116 Q4989906 Q839954 Q575759 Q179700 Q5003624 Q1081138 Q15661340 Q12516 Q12518 Q162875 Q82117 Q174782',
  // national park, nature reserve, protected area, botanical garden, zoo, park, museums
  'Q46169 Q179049 Q473972 Q167346 Q43501 Q22698 Q33506 Q207694 Q17431399 Q16735822',
  // castle, palace, fortifications, château, fortress, castle ruin, house museum, bridge, waterfall, beach, volcano, cave, lake, mountain, valley
  'Q23413 Q16560 Q57821 Q1785071 Q751876 Q57831 Q17715832 Q2087181 Q12280 Q34038 Q40080 Q8072 Q35509 Q2232001 Q23397 Q8502 Q39816',
  // mosque, cathedrals, temples, church, monasteries, pagoda, basilica, synagogue, shrine
  'Q32815 Q2977 Q56242215 Q44539 Q16970 Q44613 Q5393308 Q842402 Q163687 Q34627 Q697295',
].map((group) => `haswbstatement:${group.split(' ').map((id) => `P31=${id}`).join('|')}`)
/** World Heritage sites count whatever their type. */
const SEARCHES = [...TYPE_GROUPS, 'haswbstatement:P1435=Q9259']

/** Ordinary towns. World Heritage ones are kept: Petra and Sigiriya are also tagged as settlements. */
const SETTLEMENTS = new Set('Q515 Q486972 Q3957 Q532 Q1549591 Q5119 Q1637706 Q1093829'.split(' '))
const COUNTRIES = new Set(['Q6256', 'Q3624078'])
/** Listings spread over more countries than this (beech forests in 18) say little about any one. */
const MAX_COUNTRIES = 5

/**
 * The most famous places in each of these countries, as attractions.json entries with no visitor
 * count: { countryId: [[id, name, Commons image or null, null, null, longitude, latitude], …] }.
 */
export async function famousPlaces(countryIds, perPlace) {
  const candidates = {}
  await inParallel(countryIds, async (country) => {
    const languages = new Map()
    for (const search of SEARCHES) {
      const result = await wikidata({
        action: 'query',
        generator: 'search',
        gsrsearch: `haswbstatement:P17=${country} ${search}`,
        gsrsort: 'incoming_links_desc',
        gsrlimit: '50',
        gsrnamespace: '0',
        prop: 'pageprops',
        ppprop: 'wb-sitelinks',
      })
      for (const page of result.query?.pages ?? []) {
        const count = Number(page.pageprops?.['wb-sitelinks'] ?? 0)
        if (count >= MIN_LANGUAGES) languages.set(page.title, count)
      }
    }
    candidates[country] = [...languages].sort((a, b) => b[1] - a[1]).slice(0, CANDIDATES).map(([id]) => id)
  })

  const ids = [...new Set(Object.values(candidates).flat())]
  const batches = []
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50))
  const entries = new Map()
  await inParallel(batches, async (batch) => {
    const { entities } = await wikidata({
      action: 'wbgetentities',
      ids: batch.join('|'),
      props: 'claims|sitelinks',
      sitefilter: 'enwiki',
    })
    for (const [id, { claims, sitelinks }] of Object.entries(entities)) {
      const values = (property) => (claims?.[property] ?? []).map((claim) => claim.mainsnak.datavalue?.value)
      const title = sitelinks?.enwiki?.title
      const types = values('P31').map((type) => type?.id)
      const isHeritage = values('P1435').some((status) => status?.id === 'Q9259')
      // The sidebar links to the English article. P576 = demolished or dissolved.
      if (!title || claims.P576 || values('P17').length > MAX_COUNTRIES) continue
      if (types.some((type) => COUNTRIES.has(type) || (SETTLEMENTS.has(type) && !isHeritage))) continue
      const point = values('P625')[0]
      const lonLat = point ? [round(point.longitude), round(point.latitude)] : [null, null]
      entries.set(id, [id, title.replace(/ \([^)]*\)$/, ''), values('P18')[0] ?? null, null, null, ...lonLat])
    }
  })

  return Object.fromEntries(
    Object.entries(candidates)
      .map(([country, list]) => [country, list.map((id) => entries.get(id)).filter(Boolean).slice(0, perPlace)])
      .filter(([, list]) => list.length),
  )
}

const round = (degrees) => Math.round(degrees * 10_000) / 10_000

async function inParallel(items, work) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (queue.length) await work(queue.shift())
    }),
  )
}

async function wikidata(params, attempt = 1) {
  const query = new URLSearchParams({ ...params, format: 'json', formatversion: '2' })
  const response = await fetch(`https://www.wikidata.org/w/api.php?${query}`, {
    headers: { 'User-Agent': 'earth-explorer-build/1.0 (https://github.com/PriyankShah2004/earth-explorer)' },
    signal: AbortSignal.timeout(20_000),
  })
  const result = response.ok ? await response.json() : undefined
  // Asked to slow down: wait as long as told (or a little longer each time), then try again.
  const busy = response.status === 429 || result?.error?.code?.includes('too-busy')
  if (busy && attempt <= 5) {
    const seconds = Number(response.headers.get('Retry-After')) || 3 * attempt
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
    return wikidata(params, attempt + 1)
  }
  if (!response.ok) throw new Error(`Wikidata request failed (${response.status})`)
  if (result.error) throw new Error(`Wikidata: ${result.error.info}`)
  return result
}
