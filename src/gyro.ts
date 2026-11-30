/**
 * Shared device-tilt input for touch devices. Readings are relative to a
 * slowly drifting "rest" pose, so holding the phone at any angle feels neutral.
 */
type Listener = (x: number, y: number) => void

const listeners = new Set<Listener>()
const RANGE_DEGREES = 18
const REST_FOLLOW = 0.02

let listening = false
let permission: 'unknown' | 'granted' | 'denied' = 'unknown'
let rest: [number, number] | undefined

type OrientationCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

/** Orientation events exist in this browser (they may still never fire on desktops). */
export function gyroAvailable(): boolean {
  return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window
}

/** True on devices without a hovering pointer that expose orientation events. */
export function prefersGyro(): boolean {
  return (
    typeof window !== 'undefined'
    && 'DeviceOrientationEvent' in window
    && window.matchMedia?.('(hover: none) and (pointer: coarse)').matches === true
  )
}

/** iOS needs a user gesture before orientation events are delivered. */
export function needsGyroPermission(): boolean {
  const ctor = window.DeviceOrientationEvent as OrientationCtor | undefined
  return permission === 'unknown' && typeof ctor?.requestPermission === 'function'
}

/** Call from a user gesture (tap) to unlock orientation on iOS. */
export async function requestGyroPermission(): Promise<void> {
  const ctor = window.DeviceOrientationEvent as OrientationCtor | undefined
  if (typeof ctor?.requestPermission !== 'function')
    return
  try {
    permission = (await ctor.requestPermission()) === 'granted'
      ? 'granted'
      : 'denied'
  }
  catch {
    permission = 'denied'
  }
  if (permission === 'granted')
    ensureListening()
}

function screenAngle(): number {
  const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0
  return ((angle % 360) + 360) % 360
}

function onOrientation(event: DeviceOrientationEvent): void {
  if (event.beta === null || event.gamma === null)
    return
  // Map device axes to screen axes for the current rotation.
  let x = event.gamma
  let y = event.beta
  const angle = screenAngle()
  if (angle === 90)
    [x, y] = [y, -x]
  else if (angle === 270)
    [x, y] = [-y, x]
  else if (angle === 180)
    [x, y] = [-x, -y]

  rest ??= [x, y]
  rest[0] += (x - rest[0]) * REST_FOLLOW
  rest[1] += (y - rest[1]) * REST_FOLLOW
  const clamp = (v: number): number => Math.max(-1, Math.min(1, v / RANGE_DEGREES))
  const nx = clamp(x - rest[0])
  const ny = clamp(y - rest[1])
  for (const listener of listeners) listener(nx, ny)
}

function ensureListening(): void {
  if (listening || listeners.size === 0 || permission === 'denied')
    return
  if (needsGyroPermission())
    return
  listening = true
  window.addEventListener('deviceorientation', onOrientation)
}

function stopListening(): void {
  if (!listening)
    return
  listening = false
  rest = undefined
  window.removeEventListener('deviceorientation', onOrientation)
}

export function subscribeGyro(listener: Listener): () => void {
  listeners.add(listener)
  ensureListening()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0)
      stopListening()
  }
}
