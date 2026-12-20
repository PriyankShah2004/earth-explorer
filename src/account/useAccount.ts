import { useCallback, useEffect, useState } from 'react'
import type { Account } from './firebase'

/** Sign-in is off (and its button hidden) until both Firebase values are set at build time. */
export const ACCOUNTS_ENABLED = !!(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID)

/** Lets the globe start loading before the sign-in code (~2 s in). */
const LOAD_DELAY_MS = 2000

/** `account` is undefined until Firebase has checked for an earlier sign-in, null when signed out. */
export function useAccount() {
  const [account, setAccount] = useState<Account | null>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!ACCOUNTS_ENABLED) return
    let stop: (() => void) | undefined
    let cancelled = false
    const timer = setTimeout(() => {
      import('./firebase').then(
        ({ watchAccount }) => {
          if (!cancelled) stop = watchAccount(setAccount)
        },
        (reason) => console.error('Could not load sign-in', reason),
      )
    }, LOAD_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
      stop?.()
    }
  }, [])

  const run = useCallback(async (action: 'signIn' | 'signOut' | 'deleteAccount', failure: string) => {
    setError(undefined)
    const firebase = await import('./firebase')
    try {
      await firebase[action]()
    } catch (reason) {
      if (firebase.isCancelled(reason)) return
      console.error(failure, reason)
      setError(firebase.isPopupBlocked(reason) ? 'Your browser blocked the Google window. Allow pop-ups and try again.' : failure)
    }
  }, [])

  return {
    account,
    error,
    signIn: useCallback(() => run('signIn', 'Could not sign in. Please try again.'), [run]),
    signOut: useCallback(() => run('signOut', 'Could not sign out. Please try again.'), [run]),
    deleteAccount: useCallback(() => run('deleteAccount', 'Could not delete your account. Please try again.'), [run]),
  }
}
