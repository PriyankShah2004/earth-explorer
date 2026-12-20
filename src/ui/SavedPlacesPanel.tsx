import { useEffect } from 'react'
import { useSavedPlaces, type SavedKind, type SavedPlace } from '../account/savedPlaces'

const KIND_LABELS: Record<SavedKind, string> = {
  country: 'Country',
  state: 'State or province',
  attraction: 'Place to visit',
}

/** The signed-in person's saved places, opened from the account menu. */
export function SavedPlacesPanel({ onOpen, onClose }: { onOpen: (place: SavedPlace) => void; onClose: () => void }) {
  const { places, remove } = useSavedPlaces()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <section className="saved-panel" aria-label="Saved places">
      <header className="saved-header">
        <h2>Saved places</h2>
        <button type="button" className="sidebar-close" onClick={onClose} aria-label="Close saved places">
          ×
        </button>
      </header>
      {places.length === 0 ? (
        <p className="saved-empty">Press ♡ on a country, state or place to visit to save it here.</p>
      ) : (
        <ul className="saved-list">
          {places.map((place) => (
            <li key={place.placeId}>
              <button type="button" className="saved-open" onClick={() => onOpen(place)}>
                <span className="saved-name">{place.name}</span>
                <span className="saved-kind">{KIND_LABELS[place.kind]}</span>
              </button>
              <button
                type="button"
                className="saved-remove"
                onClick={() => remove(place.placeId)}
                aria-label={`Remove ${place.name}`}
                title="Remove"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
