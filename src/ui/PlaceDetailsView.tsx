import { useEffect, useState, type ReactNode } from 'react'
import { loadPlaceDetails, type Fact, type PlaceDetails } from '../places/details'
import type { Place } from '../places/places'
import { SaveButton } from './SaveButton'

type TabId = 'overview' | 'stats' | 'history' | 'geography' | 'culture' | 'known'

const TABS: { id: TabId; label: string; has: (details: PlaceDetails) => boolean }[] = [
  { id: 'overview', label: 'Overview', has: () => true },
  { id: 'stats', label: 'Stats', has: (d) => d.stats.length > 0 },
  { id: 'history', label: 'History', has: (d) => d.history.length > 0 },
  { id: 'geography', label: 'Geography', has: (d) => d.geography.length > 0 || d.neighbours.length > 0 },
  { id: 'culture', label: 'Culture', has: (d) => d.culture.length > 0 },
  { id: 'known', label: 'Known for', has: (d) => d.attractions.length > 0 || d.cuisine.length > 0 },
]

type Loaded = { key: string; details?: PlaceDetails; error?: boolean }

/**
 * The rich sidebar body: banner photo, flag, and tabs of facts and text from Wikidata and
 * Wikipedia. `header` is the existing kicker and close button, shown above the banner.
 */
export function PlaceDetailsView({ place, wikidataId, header }: { place: Place; wikidataId: string; header: ReactNode }) {
  const key = `${place.kind}:${wikidataId}`
  const [loaded, setLoaded] = useState<Loaded>({ key: '' })
  const [chosen, setChosen] = useState<{ key: string; tab: TabId }>({ key: '', tab: 'overview' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    loadPlaceDetails(wikidataId, place.kind).then(
      (details) => current && setLoaded({ key, details }),
      (error) => {
        console.error('Could not load place details', error)
        if (current) setLoaded({ key, error: true })
      },
    )
    return () => {
      current = false
    }
  }, [key, wikidataId, place.kind, attempt])

  const details = loaded.key === key ? loaded.details : undefined
  const failed = loaded.key === key && loaded.error
  const tabs = details ? TABS.filter((tab) => tab.has(details)) : TABS.slice(0, 1)
  const tab = chosen.key === key && tabs.some((t) => t.id === chosen.tab) ? chosen.tab : 'overview'

  return (
    <>
      {header}
      {/* Wikivoyage banners are 7:1 strips with the subject anywhere along them: shown whole. Ordinary photos are cropped. */}
      {details?.banner && (
        <img className={`details-banner${details.bannerIsPhoto ? ' is-photo' : ''}`} src={details.banner.url} alt="" />
      )}

      <div className="details-body">
        <div className="details-title">
          {details?.flagUrl && <img className="details-flag" src={details.flagUrl} alt={`Flag of ${place.name}`} />}
          <h2 className="sidebar-title">{place.name}</h2>
        </div>
        {details?.description && <p className="sidebar-subtitle">{capitalize(details.description)}</p>}

        <div className="details-tabs" role="tablist" aria-label="Place information">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="details-panel"
              className="details-tab"
              onClick={() => setChosen({ key, tab: id })}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="details-panel" role="tabpanel" id="details-panel" aria-labelledby={`tab-${tab}`}>
          {failed ? (
            <div className="details-error">
              <p>Couldn't load more about {place.name}.</p>
              <button type="button" className="details-retry" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            </div>
          ) : details ? (
            <TabContent tab={tab} details={details} />
          ) : (
            <Skeleton />
          )}
        </div>

        {details && <Credits details={details} />}
      </div>
    </>
  )
}

function TabContent({ tab, details }: { tab: TabId; details: PlaceDetails }) {
  const more = (section?: string) =>
    details.wikipediaUrl && (
      <a
        className="sidebar-link"
        href={section ? `${details.wikipediaUrl}#${section}` : details.wikipediaUrl}
        target="_blank"
        rel="noreferrer"
      >
        {section ? `Continue reading on Wikipedia ↗` : 'Read more on Wikipedia ↗'}
      </a>
    )

  switch (tab) {
    case 'overview':
      return (
        <>
          <Paragraphs items={details.summary} />
          <Facts facts={details.quickFacts} />
          {details.locatorMapUrl && <img className="details-map" src={details.locatorMapUrl} alt="Location map" />}
          {more()}
        </>
      )
    case 'stats':
      return (
        <>
          <Facts facts={details.stats} />
          {details.economy.length > 0 && (
            <>
              <h3 className="details-heading">Economy</h3>
              <Paragraphs items={details.economy} />
              {more('Economy')}
            </>
          )}
        </>
      )
    case 'history':
      return (
        <>
          <Paragraphs items={details.history} />
          {more('History')}
        </>
      )
    case 'geography':
      return (
        <>
          <Paragraphs items={details.geography} />
          {details.neighbours.length > 0 && (
            <>
              <h3 className="details-heading">Borders</h3>
              <ul className="details-chips">
                {details.neighbours.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </>
          )}
          {details.highestPoint && <Facts facts={[{ label: 'Highest point', value: details.highestPoint }]} />}
          {more('Geography')}
        </>
      )
    case 'culture':
      return (
        <>
          <Paragraphs items={details.culture} />
          {more('Culture')}
        </>
      )
    case 'known':
      return (
        <>
          {details.attractions.length > 0 && (
            <>
              <h3 className="details-heading">
                {details.attractions[0].visitorsPerYear ? 'Most visited places' : 'Famous places'}
              </h3>
              <ul className="details-landmarks">
                {details.attractions.map((site) => (
                  <li key={site.id} className="details-landmark">
                    <a
                      href={`https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/${site.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {site.imageUrl ? <img src={site.imageUrl} alt="" loading="lazy" /> : <span className="details-noimage" />}
                      <span className="details-landmark-name">{site.name}</span>
                      {site.visitorsPerYear && (
                        <span className="details-landmark-visitors">
                          {formatVisitors(site.visitorsPerYear)} visitors a year{site.year && ` (${site.year})`}
                        </span>
                      )}
                    </a>
                    {site.longitude !== undefined && site.latitude !== undefined && (
                      <SaveButton
                        className="details-landmark-save"
                        place={{ placeId: site.id, kind: 'attraction', name: site.name, longitude: site.longitude, latitude: site.latitude }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {details.cuisine.length > 0 && (
            <>
              <h3 className="details-heading">Food</h3>
              <Paragraphs items={details.cuisine} />
              {more('Cuisine')}
            </>
          )}
        </>
      )
  }
}

function Paragraphs({ items }: { items: string[] }) {
  return (
    <div className="details-text">
      {items.map((text) => (
        <p key={text.slice(0, 40)}>{text}</p>
      ))}
    </div>
  )
}

function Facts({ facts }: { facts: Fact[] }) {
  if (!facts.length) return null
  return (
    <dl className="sidebar-facts">
      {facts.map(({ label, value, year }) => (
        <div key={label} className="sidebar-fact">
          <dt>
            {label}
            {year && <span className="details-year"> ({year})</span>}
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Skeleton() {
  return (
    <div className="details-skeleton" aria-label="Loading">
      {[92, 100, 85, 96, 60].map((width, i) => (
        <span key={i} style={{ width: `${width}%` }} />
      ))}
    </div>
  )
}

function Credits({ details }: { details: PlaceDetails }) {
  const { banner } = details
  return (
    <footer className="details-credits">
      Text from{' '}
      <a href={details.wikipediaUrl} target="_blank" rel="noreferrer">
        Wikipedia
      </a>{' '}
      (
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
        CC BY-SA 4.0
      </a>
      ). Facts from Wikidata.
      {banner && (
        <>
          {' '}
          Photo:{' '}
          <a href={banner.pageUrl} target="_blank" rel="noreferrer">
            {banner.credit ?? 'Wikimedia Commons'}
          </a>
          {banner.license && `, ${banner.license}`}.
        </>
      )}{' '}
      Visitor numbers from Wikidata; place photos from Wikimedia Commons.
    </footer>
  )
}

const visitorsFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const formatVisitors = (count: number) => visitorsFormat.format(count)

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
