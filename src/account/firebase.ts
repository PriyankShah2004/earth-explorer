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
  /** Firebase's user ID, the same one the Worker gets from the sign-in token. */
  id: string
  name: string
  email?: string
  photoUrl?: string
}

/** Calls back with the signed-in account (or null) now and whenever it changes. */
export function watchAccount(onChange: (account: Account | null) => void): () => void {
  return onAuthStateChanged(auth, (user) =>
    onChange(
      user && {
        id: user.uid,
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

/** Proof of who is signed in, for our Worker. Firebase renews it before it expires. */
export const idToken = async (): Promise<string | undefined> => auth.currentUser?.getIdToken()

/**
 * Permanently removes the account and everything saved with it. Firebase wants a fresh sign-in
 * first, so this asks for one. Saved data goes first: if that fails, the account stays, so the
 * person can try again rather than leave data behind that nobody can reach.
 */
export async function deleteAccount(): Promise<void> {
  const user = auth.currentUser
  if (!user) return
  await reauthenticateWithPopup(user, new GoogleAuthProvider())
  const response = await fetch('/api/me', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  })
  if (!response.ok) throw new Error(`Could not delete saved places (${response.status})`)
  await deleteUser(user)
}
