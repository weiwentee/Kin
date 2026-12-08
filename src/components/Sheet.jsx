import { useEffect, useRef } from 'react'

// The phone's back gesture (or the browser's Back) closes an open sheet first, instead of leaving the page.
// Opening a sheet adds one step to the browser history; going back removes it and closes the sheet.
// The step is added a moment after opening, so React's double start-up check in development doesn't add two.
let nextId = 1
// eslint-disable-next-line react-refresh/only-export-components
export function useBackCloses(onClose) {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const id = nextId++
    let pushed = false
    const onPop = () => {
      if (pushed && window.history.state?.kinSheet !== id) {
        pushed = false
        close.current()
      }
    }
    const timer = setTimeout(() => {
      window.history.pushState({ ...window.history.state, kinSheet: id }, '')
      pushed = true
      window.addEventListener('popstate', onPop)
    }, 0)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('popstate', onPop)
      // Closed by a button: take our history step back off, so Back doesn't need two presses.
      if (pushed && window.history.state?.kinSheet === id) window.history.back()
    }
  }, [])
}

// A bottom sheet: slides up over the page, closes on the backdrop, Escape, the phone's Back or onClose.
export default function Sheet({ title, onClose, children, className = '' }) {
  const box = useRef(null)
  useBackCloses(onClose)

  useEffect(() => {
    box.current?.querySelector('input, select, textarea, button')?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={box} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  )
}
