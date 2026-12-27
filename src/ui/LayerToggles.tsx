interface Layer {
  shown: boolean
  onChange: (shown: boolean) => void
}

interface LayerTogglesProps {
  stateBorders: Layer
  cities: Layer
}

/** Switches that hide or show parts of the map. Country borders and names always show. */
export function LayerToggles({ stateBorders, cities }: LayerTogglesProps) {
  return (
    <div className="layer-toggles">
      <LayerToggle
        {...stateBorders}
        label="State borders"
        what="state and province borders"
        icon="M3 5.5 7.5 3.5l5 2 4.5-2v11l-4.5 2-5-2L3 16.5z M7.5 3.5v11 M12.5 5.5v11"
      />
      <LayerToggle {...cities} label="Cities" what="city names" icon="M7.5 9.5H3v7h14V8h-4.5 M7.5 16.5v-13h5v13" />
    </div>
  )
}

function LayerToggle({ shown, onChange, label, what, icon }: Layer & { label: string; what: string; icon: string }) {
  return (
    <button
      type="button"
      className="layer-toggle"
      aria-label={label}
      aria-pressed={shown}
      title={`${shown ? 'Hide' : 'Show'} ${what}`}
      onClick={() => onChange(!shown)}
    >
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path
          d={icon}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeDasharray={shown ? undefined : '2 2'}
        />
      </svg>
      <span>{label}</span>
    </button>
  )
}
