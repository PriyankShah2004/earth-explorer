import { useEffect, useRef, useState } from 'react'
import type { useAccount } from '../account/useAccount'

type AccountMenuProps = ReturnType<typeof useAccount> & {
  savedCount: number
  onShowSaved: () => void
}

/** Top-left corner: "Sign in with Google", or the signed-in person's picture with a small menu. */
export function AccountMenu({ account, error, signIn, signOut, deleteAccount, savedCount, onShowSaved }: AccountMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // Nothing until the earlier session is known, so the button doesn't flash for signed-in people.
  if (account === undefined) return null

  const choose = (action: () => void) => () => {
    setOpen(false)
    action()
  }
  const confirmDelete = () => {
    if (window.confirm('Delete your account and your saved places? This cannot be undone.')) void deleteAccount()
  }

  return (
    <div className="account" ref={rootRef}>
      {account ? (
        <button
          type="button"
          className="account-avatar"
          aria-label={`Account: ${account.name}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {account.photoUrl ? (
            <img src={account.photoUrl} alt="" referrerPolicy="no-referrer" />
          ) : (
            account.name.charAt(0).toUpperCase()
          )}
        </button>
      ) : (
        <button type="button" className="account-sign-in" onClick={() => void signIn()}>
          Sign in with Google
        </button>
      )}
      {account && open && (
        <div className="account-menu">
          <p className="account-name">{account.name}</p>
          {account.email && <p className="account-email">{account.email}</p>}
          <button type="button" onClick={choose(onShowSaved)}>
            Saved places ({savedCount})
          </button>
          <button type="button" onClick={choose(() => void signOut())}>
            Sign out
          </button>
          <button type="button" className="is-danger" onClick={choose(confirmDelete)}>
            Delete account
          </button>
        </div>
      )}
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
