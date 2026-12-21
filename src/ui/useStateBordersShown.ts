import { useCallback, useState } from 'react'

const STORAGE_KEY = 'stateBordersShown'

/** Whether state/province borders are shown, remembered in this browser between visits. */
export function useStateBordersShown(): [boolean, (shown: boolean) => void] {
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
