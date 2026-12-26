import { useRef, type PointerEvent, type RefObject } from 'react'

/** Below this the sidebar is a sheet along the bottom; the same width as in index.css. */
const PHONE = '(max-width: 600px)'
/** A finger moving less than this is a tap, not a swipe. */
const SWIPE_START = 8
/** Swiping further than this folds or unfolds the sheet; less, and it springs back. */
const SWIPE_ENOUGH = 40

/**
 * Lets a finger on the sheet's header fold it down to a bar and pull it up again. The sheet follows
 * the finger through the `--drag` CSS variable, so swiping doesn't re-render React.
 */
export function useSheetSwipe(sheet: RefObject<HTMLElement | null>, minimized: boolean, onMinimize: (minimized: boolean) => void) {
  const swipe = useRef<{ pointer: number; startY: number; moved: boolean } | null>(null)
  /** The browser still sends a click after a swipe. */
  const ignoreClick = useRef(false)

  const settle = () => {
    swipe.current = null
    sheet.current?.removeAttribute('data-dragging')
    sheet.current?.style.removeProperty('--drag')
  }

  return {
    onPointerDown(event: PointerEvent) {
      ignoreClick.current = false
      if (!event.isPrimary || !window.matchMedia(PHONE).matches) return
      swipe.current = { pointer: event.pointerId, startY: event.clientY, moved: false }
      // Keeps a fast mouse from escaping the header. Not on buttons, which would lose their clicks.
      if (!(event.target as Element).closest('button')) event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event: PointerEvent) {
      const current = swipe.current
      if (!current || event.pointerId !== current.pointer) return
      const distance = event.clientY - current.startY
      if (!current.moved) {
        if (Math.abs(distance) < SWIPE_START) return
        current.moved = true
        // For swipes that started on a button: now it's not a tap.
        event.currentTarget.setPointerCapture(event.pointerId)
        sheet.current?.setAttribute('data-dragging', '')
      }
      sheet.current?.style.setProperty('--drag', `${distance}px`)
    },
    onPointerUp(event: PointerEvent) {
      const current = swipe.current
      if (!current || event.pointerId !== current.pointer) return
      const distance = event.clientY - current.startY
      settle()
      if (!current.moved) return
      ignoreClick.current = true
      if (minimized ? distance < -SWIPE_ENOUGH : distance > SWIPE_ENOUGH) onMinimize(!minimized)
    },
    onPointerCancel: settle,
    /** Tapping anywhere on the bar, besides its buttons, opens it again. */
    onClick(event: { target: EventTarget }) {
      const afterSwipe = ignoreClick.current
      ignoreClick.current = false
      if (afterSwipe || !minimized || (event.target as Element).closest('button')) return
      onMinimize(false)
    },
  }
}
