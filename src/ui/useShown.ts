import { useCallback, useState } from 'react'

/**
 * Whether a part of the map is shown, remembered in this browser between visits. Shown at first.
 * `stateBordersShown` also covers state names: it keeps its first name so visitors' choices aren't lost.
 */
export function useShown(storageKey: 'stateBordersShown' | 'citiesShown'): [boolean, (shown: boolean) => void] {
  const [shown, setShown] = useState(() => readStored(storageKey))
  const update = useCallback(
    (next: boolean) => {
      setShown(next)
      try {
        localStorage.setItem(storageKey, String(next))
      } catch {
        // Storage can be blocked (e.g. some private windows): the choice then lasts until reload.
      }
    },
    [storageKey],
  )
  return [shown, update]
}

function readStored(storageKey: string): boolean {
  try {
    return localStorage.getItem(storageKey) !== 'false'
  } catch {
    return true
  }
}
