/**
 * Shared page-wide pointer input for `trigger="page-hover"`: one listener on
 * the window, fanned out to every subscribed element.
 */
type Listener = (point: { x: number, y: number } | null) => void

const listeners = new Set<Listener>()
let listening = false

function onMove(event: PointerEvent): void {
  if (event.pointerType === 'touch')
    return
  const point = { x: event.clientX, y: event.clientY }
  for (const listener of listeners)
    listener(point)
}

function onLeave(): void {
  for (const listener of listeners)
    listener(null)
}

function onOut(event: PointerEvent): void {
  // `relatedTarget` is null when the pointer leaves the window.
  if (!event.relatedTarget)
    onLeave()
}

/** Subscribe to the pointer position in client coordinates; `null` when it leaves the page. */
export function subscribePagePointer(listener: Listener): () => void {
  listeners.add(listener)
  if (!listening) {
    listening = true
    addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerout', onOut)
    addEventListener('blur', onLeave)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && listening) {
      listening = false
      removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerout', onOut)
      removeEventListener('blur', onLeave)
    }
  }
}
