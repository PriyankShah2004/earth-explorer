import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { search, type SearchKind, type SearchResult } from '../places/search'

/** Wait this long after the last key before searching, so typing a word makes one request. */
const DEBOUNCE_MS = 250
const MIN_LENGTH = 2

const KIND_LABELS: Partial<Record<SearchKind, string>> = { country: 'Country', state: 'State or province' }

type Status = 'idle' | 'searching' | 'done' | 'error'

/** The search box, top-left: type a place, pick a match, and the globe goes there. */
export function SearchBox({ onChoose }: { onChoose: (result: SearchResult) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const trimmed = query.trim()
  useEffect(() => {
    if (trimmed.length < MIN_LENGTH) return
    let current = true
    const timer = setTimeout(() => {
      setStatus('searching')
      search(trimmed).then(
        (found) => {
          if (!current) return
          setResults(found)
          setActive(0)
          setStatus('done')
        },
        () => current && setStatus('error'),
      )
    }, DEBOUNCE_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [trimmed])

  // Close the list on a click anywhere else.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const choose = (result: SearchResult) => {
    setQuery(result.name)
    setOpen(false)
    onChoose(result)
  }

  const short = trimmed.length < MIN_LENGTH
  const shown = short ? [] : results
  const listOpen = open && !short && (status !== 'idle' || shown.length > 0)

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      if (shown.length) setActive((i) => (i + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length)
    } else if (event.key === 'Enter') {
      // Before the first answer arrives there is nothing to go to yet.
      if (listOpen && shown[active]) {
        event.preventDefault()
        choose(shown[active])
      }
    } else if (event.key === 'Escape') {
      if (listOpen) setOpen(false)
      else setQuery('')
    }
  }

  return (
    <div className="search" ref={rootRef} role="search">
      <input
        type="search"
        className="search-input"
        placeholder="Search for a place"
        aria-label="Search for a place"
        role="combobox"
        aria-expanded={listOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={listOpen && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        maxLength={100}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {listOpen && (
        <div className="search-results">
          {shown.length > 0 && (
            <ul id={listId} role="listbox" aria-label="Places found">
              {shown.map((result, index) => (
                <li
                  key={result.id}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className={index === active ? 'is-active' : undefined}
                  onPointerEnter={() => setActive(index)}
                  // Before the input loses focus, so the list is still there to click.
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => choose(result)}
                >
                  <span className="search-name">
                    {result.name}
                    {KIND_LABELS[result.kind] && <span className="search-kind">{KIND_LABELS[result.kind]}</span>}
                  </span>
                  {result.description && <span className="search-description">{result.description}</span>}
                </li>
              ))}
            </ul>
          )}
          {shown.length === 0 && (
            <p className="search-note" role="status">
              {status === 'error'
                ? 'Search is not working right now. Please try again.'
                : status === 'done'
                  ? 'No places found.'
                  : 'Searching…'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
