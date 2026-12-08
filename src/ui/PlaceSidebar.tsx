import { useEffect, useRef } from 'react'
import type { Place } from '../places/places'

const numberFormat = new Intl.NumberFormat('en-US')

/**
 * Details for the clicked country or state. Shows what we know today; descriptions and more
 * info will be added later, keyed by the place's Wikidata ID.
 */
export function PlaceSidebar({ place, onClose }: { place: Place | null; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!place) return
    closeRef.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [place, onClose])

  return (
    <aside className={`sidebar${place ? ' is-open' : ''}`} aria-label="Place details" aria-hidden={!place}>
      {place && (
        <>
          <header className="sidebar-header">
            <p className="sidebar-kicker">{kicker(place)}</p>
            <button ref={closeRef} type="button" className="sidebar-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </header>
          <h2 className="sidebar-title">{place.name}</h2>
          {place.kind === 'country' && place.formalName && <p className="sidebar-subtitle">{place.formalName}</p>}

          <dl className="sidebar-facts">{facts(place)}</dl>

          {place.wikidataId && (
            <a
              className="sidebar-link"
              href={`https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/${place.wikidataId}`}
              target="_blank"
              rel="noreferrer"
            >
              Read more on Wikipedia ↗
            </a>
          )}
        </>
      )}
    </aside>
  )
}

function kicker(place: Place) {
  if (place.kind === 'state') return `${place.type ?? 'Region'} · ${place.country}`
  if (place.territoryOf) return `Territory of ${place.territoryOf}`
  return place.continent ?? ''
}

function facts(place: Place) {
  const rows: [string, string][] = []
  if (place.kind === 'country') {
    if (place.continent) rows.push(['Continent', place.continent])
    if (place.subregion && place.subregion !== place.continent) rows.push(['Region', place.subregion])
    if (place.population) {
      const year = place.populationYear ? ` (${place.populationYear} est.)` : ' (est.)'
      rows.push([`Population${year}`, numberFormat.format(place.population)])
    }
  } else {
    rows.push(['Country', place.country])
    if (place.type) rows.push(['Type', place.type])
  }
  return rows.map(([term, value]) => (
    <div key={term} className="sidebar-fact">
      <dt>{term}</dt>
      <dd>{value}</dd>
    </div>
  ))
}
