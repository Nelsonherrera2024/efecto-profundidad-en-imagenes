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
let rest: { angle: number, x: number, y: number } | undefined

type OrientationCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

/** Orientation events exist in this browser (they may still never fire on desktops). */
export function gyroAvailable(): boolean {
  return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window
}

/** True on touch-primary devices without a hovering pointer. */
export function prefersTouchInput(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(hover: none) and (pointer: coarse)').matches === true
}

/** True on devices without a hovering pointer that expose orientation events. */
export function prefersGyro(): boolean {
  return gyroAvailable() && prefersTouchInput()
}

/** A permission grant alone does not guarantee usable readings. */
export function hasGyroReading(): boolean {
  return rest !== undefined
}

const permissionListeners = new Set<(permission: GyroPermission) => void>()

function setPermission(next: typeof permission): void {
  if (permission === next)
    return
  permission = next
  const current = getGyroPermission()
  for (const listener of permissionListeners)
    listener(current)
}

/** Called when `getGyroPermission()` changes, e.g. after a grant or once readings arrive. */
export function onGyroPermissionChange(listener: (permission: GyroPermission) => void): () => void {
  permissionListeners.add(listener)
  return () => permissionListeners.delete(listener)
}

/** iOS needs a user gesture before orientation events are delivered. */
export function needsGyroPermission(): boolean {
  const ctor = window.DeviceOrientationEvent as OrientationCtor | undefined
  return permission === 'unknown' && typeof ctor?.requestPermission === 'function'
}

/**
 * Gyro access on this device:
 * - `unavailable`: no orientation events (most desktops)
 * - `prompt`: the browser asks first (iOS Safari); call `requestGyroPermission()` from a tap
 * - `granted` / `denied`: the answer, for this page load
 * - `not-required`: events flow without asking (Android, most others)
 */
export type GyroPermission = 'unavailable' | 'prompt' | 'granted' | 'denied' | 'not-required'

export function getGyroPermission(): GyroPermission {
  if (!gyroAvailable())
    return 'unavailable'
  const ctor = window.DeviceOrientationEvent as OrientationCtor | undefined
  if (typeof ctor?.requestPermission !== 'function')
    return 'not-required'
  return permission === 'unknown'
    ? 'prompt'
    : permission
}

/**
 * Ask for gyro access. Must run inside a user gesture (a tap or click handler),
 * or iOS rejects it. Elements start following the tilt as soon as it is granted.
 */
export async function requestGyroPermission(): Promise<GyroPermission> {
  const ctor = window.DeviceOrientationEvent as OrientationCtor | undefined
  if (typeof ctor?.requestPermission !== 'function')
    return getGyroPermission()
  try {
    setPermission((await ctor.requestPermission()) === 'granted'
      ? 'granted'
      : 'denied')
  }
  catch {
    setPermission('denied')
  }
  if (permission === 'granted')
    ensureListening()
  return getGyroPermission()
}

function screenAngle(): number {
  const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0
  return ((angle % 360) + 360) % 360
}

function onOrientation(event: DeviceOrientationEvent): void {
  let { gamma: x, beta: y } = event
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y))
    return
  // Real readings mean access is already allowed (Chrome exposes
  // `requestPermission` too, but never gates the events behind it).
  if (permission === 'unknown')
    setPermission('granted')
  // Map device axes to screen axes for the current rotation.
  const angle = screenAngle()
  if (angle === 90)
    [x, y] = [y, -x]
  else if (angle === 270)
    [x, y] = [-y, x]
  else if (angle === 180)
    [x, y] = [-x, -y]

  // The previous rest pose was measured along different screen axes after a rotation.
  if (rest?.angle !== angle)
    rest = { angle, x, y }
  rest.x += (x - rest.x) * REST_FOLLOW
  rest.y += (y - rest.y) * REST_FOLLOW
  const clamp = (v: number): number => Math.max(-1, Math.min(1, v / RANGE_DEGREES))
  const nx = clamp(x - rest.x)
  const ny = clamp(y - rest.y)
  for (const listener of listeners) listener(nx, ny)
}

function ensureListening(): void {
  if (listening || listeners.size === 0 || permission === 'denied')
    return
  // Listen even before any prompt: where no permission is needed, readings
  // simply arrive; on iOS nothing comes until `requestGyroPermission()` succeeds.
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
