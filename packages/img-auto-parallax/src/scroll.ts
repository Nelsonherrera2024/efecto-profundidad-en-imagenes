/**
 * Shared scroll input for `trigger="scroll"`: one capturing listener (so nested
 * scroll containers count too) plus resize, batched to one notification per
 * frame and fanned out to every subscribed element.
 */
type Listener = () => void

const listeners = new Set<Listener>()
let frame: number | undefined

function flush(): void {
  frame = undefined
  for (const listener of listeners)
    listener()
}

function schedule(): void {
  frame ??= requestAnimationFrame(flush)
}

/** Call `listener` once per frame in which the page (or any scroll container) scrolled or resized. */
export function subscribeScroll(listener: Listener): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    document.addEventListener('scroll', schedule, { capture: true, passive: true })
    addEventListener('resize', schedule, { passive: true })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      document.removeEventListener('scroll', schedule, { capture: true })
      removeEventListener('resize', schedule)
      if (frame !== undefined)
        cancelAnimationFrame(frame)
      frame = undefined
    }
  }
}

/**
 * Where a box sits in the viewport along one axis: 1 while it is just past the
 * end (below / right of the viewport), 0 centred, -1 once it is past the start.
 * Scrolling down carries an image from 1 to -1.
 */
export function scrollProgress(start: number, size: number, viewport: number): number {
  const travel = (viewport + size) / 2
  if (travel <= 0)
    return 0
  const offset = (start + size / 2 - viewport / 2) / travel
  return Math.max(-1, Math.min(1, offset))
}
