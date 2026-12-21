interface StateBordersToggleProps {
  shown: boolean
  onChange: (shown: boolean) => void
}

/** A switch that hides or shows state/province borders. Country borders always show. */
export function StateBordersToggle({ shown, onChange }: StateBordersToggleProps) {
  return (
    <button
      type="button"
      className="borders-toggle"
      aria-label="State borders"
      aria-pressed={shown}
      title={shown ? 'Hide state and province borders' : 'Show state and province borders'}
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
      <span>State borders</span>
    </button>
  )
}
