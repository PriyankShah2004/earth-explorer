// How Wikidata's raw values turn into the sidebar's figures. Wikidata is faked: no network.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { fetchPlaceDetails } from '../src/places/details-source.ts'

const realFetch = globalThis.fetch
afterEach(() => (globalThis.fetch = realFetch))

const claim = (value) => ({ rank: 'normal', mainsnak: { datavalue: { value } } })
const quantity = (amount, unit) =>
  claim({ amount: `+${amount}`, unit: unit === '1' ? '1' : `http://www.wikidata.org/entity/${unit}` })
const date = (time, precision) => claim({ time: `${time}T00:00:00Z`, precision })

/** The stats for a country with these Wikidata statements, as { label: value }. */
async function stats(claims, labels = {}) {
  globalThis.fetch = async (url) => {
    const ids = new URL(url).searchParams.get('ids').split('|')
    const entities = ids.map((id) => [id, id === 'Q1' ? { claims } : { labels: { en: { value: labels[id] } } }])
    return Response.json({ entities: Object.fromEntries(entities) })
  }
  const details = await fetchPlaceDetails('Q1', 'country', { attractions: {} })
  return Object.fromEntries(details.stats.map(({ label, value }) => [label, value]))
}

test('converts areas to km²', async () => {
  const area = async (amount, unit) => (await stats({ P2046: [quantity(amount, unit)] })).Area
  assert.equal(await area(1234, 'Q712226'), '1,234 km²')
  assert.equal(await area(50_000, 'Q35852'), '500 km²') // hectares
  assert.equal(await area(20_000_000, 'Q25343'), '20 km²') // m²
  assert.equal(await area(100, 'Q232291'), '259 km²') // square miles
  assert.equal(await area(0.49, 'Q712226'), '0.49 km²')
  assert.equal(await area(100, 'Q828224'), undefined) // kilometres: not an area
})

test('shows money in its own currency', async () => {
  const gdp = async (unit) => (await stats({ P2131: [quantity(4_200_000_000_000, unit)] })).GDP
  assert.equal(await gdp('Q4917'), 'US$4.2T')
  assert.equal(await gdp('Q4916'), '€4.2T')
  assert.equal(await gdp('Q1104069'), 'CA$4.2T')
  assert.equal(await gdp('Q999'), undefined)
})

test('formats founding dates, using the earliest', async () => {
  const founded = async (...dates) => (await stats({ P571: dates })).Founded
  assert.equal(await founded(date('+1784-01-14', 11), date('+1776-07-04', 11)), 'July 4, 1776')
  assert.equal(await founded(date('+1898-00-00', 9)), '1898')
  assert.equal(await founded(date('-0660-02-11', 11), date('-2070-00-00', 9)), '2070 BC')
})

test('summarizes many time zones, including half-hour ones', async () => {
  const labels = { Q2: 'UTC−08:00', Q3: 'UTC−03:30', Q4: 'UTC−05:00', Q5: 'UTC−07:00' }
  const zones = Object.keys(labels).map((id) => claim({ id }))
  assert.equal((await stats({ P421: zones }, labels))['Time zones'], '4 time zones, UTC−08:00 to UTC−03:30')
})
