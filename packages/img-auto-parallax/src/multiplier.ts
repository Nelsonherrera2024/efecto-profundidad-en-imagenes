import type { ParallaxAxes, ParallaxMultiplier, ParallaxMultiplierOptions, ParallaxSource } from './types'

const SOURCES: readonly ParallaxSource[] = [
  'hover',
  'gyro',
  'scroll',
  'sway',
  'manual',
]

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Keep only finite `x` / `y`, or a finite number for both. */
function readAxes(value: unknown): number | ParallaxAxes | undefined {
  if (finite(value))
    return value
  if (!value || typeof value !== 'object')
    return undefined
  const { x, y } = value as Record<string, unknown>
  const axes: ParallaxAxes = {}
  if (finite(x))
    axes.x = x
  if (finite(y))
    axes.y = y
  return axes
}

/**
 * Parse the `multiplier` attribute: a number (`0.5`), an `x y` pair (`-1 1`, or
 * `-1, 1`), or a JSON object (`{"x": 0, "gyro": {"y": 2}}`). Anything else is 1.
 */
export function parseMultiplier(value: string | null): ParallaxMultiplier {
  const text = value?.trim()
  if (!text)
    return 1
  const number = Number(text)
  if (Number.isFinite(number))
    return number
  if (!text.startsWith('{')) {
    const pair = text.split(/\s*,\s*|\s+/)
    const [x, y] = pair.map(Number) as [number, number]
    return pair.length === 2 && Number.isFinite(x) && Number.isFinite(y)
      ? { x, y }
      : 1
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  }
  catch {
    return 1
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return 1
  const result = readAxes(parsed) as ParallaxMultiplierOptions
  for (const source of SOURCES) {
    const axes = readAxes((parsed as Record<string, unknown>)[source])
    if (axes !== undefined)
      result[source] = axes
  }
  return result
}

/** The attribute form of a multiplier: a number, an `x y` pair, or JSON. */
export function stringifyMultiplier(value: ParallaxMultiplier | string): string {
  if (typeof value === 'string' || typeof value === 'number')
    return String(value)
  const keys = Object.keys(value).filter(key => (value as Record<string, unknown>)[key] !== undefined)
  if (keys.length === 2 && finite(value.x) && finite(value.y))
    return `${value.x} ${value.y}`
  return JSON.stringify(value)
}

/**
 * The [x, y] factor for one input source: the source's own axes where given,
 * else the base `x` / `y`, else 1. A plain number applies to both axes.
 */
export function resolveMultiplier(value: ParallaxMultiplier, source: ParallaxSource): [number, number] {
  if (typeof value === 'number')
    return [value, value]
  const own = value[source]
  const pick = (axis: 'x' | 'y'): number => {
    if (typeof own === 'number')
      return own
    return own?.[axis] ?? value[axis] ?? 1
  }
  return [
    pick('x'),
    pick('y'),
  ]
}
