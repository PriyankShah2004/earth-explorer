import { useCallback, useState } from 'react'

const STORAGE_KEY = 'bordersShown'

/** Whether borders are shown, remembered in this browser between visits. */
export function useBordersShown(): [boolean, (shown: boolean) => void] {
  const [shown, setShown] = useState(() => readStored())
  const update = useCallback((next: boolean) => {
    setShown(next)
    try {
      localStorage.setItem(STORAGE_KEY, String(next))
    } catch {
      // Storage can be blocked (e.g. some private windows): the choice then lasts until reload.
    }
  }, [])
  return [shown, update]
}

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}
