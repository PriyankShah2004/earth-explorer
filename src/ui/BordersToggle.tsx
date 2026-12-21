interface BordersToggleProps {
  shown: boolean
  onChange: (shown: boolean) => void
}

/** A switch that hides or shows country and state/province borders. */
export function BordersToggle({ shown, onChange }: BordersToggleProps) {
  return (
    <button
      type="button"
      className="borders-toggle"
      aria-label="Borders"
      aria-pressed={shown}
      title={shown ? 'Hide borders' : 'Show borders'}
      onClick={() => onChange(!shown)}
    >
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path
          d="M3 5.5 7.5 3.5l5 2 4.5-2v11l-4.5 2-5-2L3 16.5z M7.5 3.5v11 M12.5 5.5v11"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeDasharray={shown ? undefined : '2 2'}
        />
      </svg>
      <span>Borders</span>
    </button>
  )
}
