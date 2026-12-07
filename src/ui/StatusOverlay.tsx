import type { GlobeStatus } from '../globe/createViewer'

/**
 * Covers the globe while it loads, then fades away. If loading fails, explains what happened
 * and offers a retry.
 */
export function StatusOverlay({ status }: { status: GlobeStatus }) {
  if (status === 'error') {
    return (
      <div className="status-overlay" role="alert">
        <div className="status-card">
          <h1>The Earth didn't load</h1>
          <p>The satellite imagery couldn't be reached. Check your internet connection and try again.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={`status-overlay${status === 'ready' ? ' is-hidden' : ''}`} aria-hidden={status === 'ready'}>
      <div className="status-loading" role="status">
        <span className="status-spinner" aria-hidden="true" />
        Loading Earth…
      </div>
    </div>
  )
}
