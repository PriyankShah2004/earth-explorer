/**
 * Google sign-in through Firebase Authentication. Firebase only answers "who is this?"; saved data
 * lives in our own Worker. Imported on demand (see useAccount.ts) to keep it out of the first load.
 */
import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  deleteUser,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth'

const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID
const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
})
// initializeAuth rather than getAuth: only bundles the sign-in methods named here.
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
})

export interface Account {
  name: string
  email?: string
  photoUrl?: string
}

/** Calls back with the signed-in account (or null) now and whenever it changes. */
export function watchAccount(onChange: (account: Account | null) => void): () => void {
  return onAuthStateChanged(auth, (user) =>
    onChange(
      user && {
        name: user.displayName ?? user.email ?? 'Your account',
        email: user.email ?? undefined,
        photoUrl: user.photoURL ?? undefined,
      },
    ),
  )
}

export async function signIn(): Promise<void> {
  await signInWithPopup(auth, new GoogleAuthProvider())
}

export const signOut = () => firebaseSignOut(auth)

/** Permanently removes the account. Firebase wants a fresh sign-in first, so this asks for one. */
export async function deleteAccount(): Promise<void> {
  const user = auth.currentUser
  if (!user) return
  await reauthenticateWithPopup(user, new GoogleAuthProvider())
  await deleteUser(user)
}

/** The person closed or replaced the Google window: not an error worth showing. */
export const isCancelled = (error: unknown) =>
  ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(codeOf(error) ?? '')

export const isPopupBlocked = (error: unknown) => codeOf(error) === 'auth/popup-blocked'

const codeOf = (error: unknown) => (error as { code?: string } | undefined)?.code
