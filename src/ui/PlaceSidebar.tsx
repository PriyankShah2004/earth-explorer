import { useEffect, useRef } from 'react'
import type { Place } from '../places/places'
import { PlaceDetailsView } from './PlaceDetailsView'
import { SaveButton } from './SaveButton'

const numberFormat = new Intl.NumberFormat('en-US')

/**
 * Details for the open place. Places with a Wikidata ID (nearly all) get the rich
 * view with a photo and tabs; the few without one show the basic facts from Natural Earth.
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

  const wikidataId = place?.wikidataId
  const header = place && (
    <header className="sidebar-header">
      <p className="sidebar-kicker">{kicker(place)}</p>
      {wikidataId && (
        <SaveButton
          className="sidebar-save"
          place={{ placeId: wikidataId, kind: place.kind === 'place' ? 'attraction' : place.kind, name: place.name, longitude: place.longitude, latitude: place.latitude }}
        />
      )}
      <button ref={closeRef} type="button" className="sidebar-close" onClick={onClose} aria-label="Close">
        ×
      </button>
    </header>
  )

  return (
    <aside
      className={`sidebar${place ? ' is-open' : ''}${wikidataId ? ' is-rich' : ''}`}
      aria-label="Place details"
      aria-hidden={!place}
    >
      {place && wikidataId && <PlaceDetailsView place={place} wikidataId={wikidataId} header={header} />}
      {place && !wikidataId && (
        <>
          {header}
          <h2 className="sidebar-title">{place.name}</h2>
          {place.kind === 'country' && place.formalName && <p className="sidebar-subtitle">{place.formalName}</p>}

          <dl className="sidebar-facts">{facts(place)}</dl>
        </>
      )}
    </aside>
  )
}

function kicker(place: Place) {
  if (place.kind === 'place') return place.label ?? ''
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
  } else if (place.kind === 'state') {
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
