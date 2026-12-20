import { useSavedPlaces, type NewSavedPlace } from '../account/savedPlaces'

/** A heart that saves or unsaves a place. Hidden when sign-in isn't set up. */
export function SaveButton({ place, className = '' }: { place: NewSavedPlace; className?: string }) {
  const { enabled, isSaved, toggle } = useSavedPlaces()
  if (!enabled) return null
  const saved = isSaved(place.placeId)
  const label = saved ? `Remove ${place.name} from your saved places` : `Save ${place.name}`
  return (
    <button
      type="button"
      className={`save-button${saved ? ' is-saved' : ''} ${className}`}
      aria-pressed={saved}
      aria-label={label}
      title={saved ? 'Saved' : 'Save'}
      onClick={() => toggle(place)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.7 1.1 5 2.8 1.3-1.7 3-2.8 5-2.8 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
      </svg>
    </button>
  )
}
