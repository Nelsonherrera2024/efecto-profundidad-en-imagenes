/** Parse a numeric attribute, clamped, falling back for missing or invalid values. */
export function parseNumber(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value.trim() === '')
    return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed)
    ? Math.min(max, Math.max(min, parsed))
    : fallback
}

/** Parse an enumerated attribute, falling back for missing or unknown values. */
export function parseEnum<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  const normalized = value?.trim().toLowerCase()
  return (allowed as readonly string[]).includes(normalized ?? '')
    ? normalized as T
    : fallback
}

/** `width="300"` → `300px`; anything that is not a plain number is ignored, like on `<img>`. */
export function dimensionToCss(value: string | null): string | null {
  if (value === null)
    return null
  const trimmed = value.trim()
  return /^\d+(?:\.\d+)?$/.test(trimmed)
    ? `${trimmed}px`
    : null
}

/** Exponential smoothing factor for a frame of `dt` seconds with time constant `tauMs`. */
export function easeFactor(dt: number, tauMs: number): number {
  if (tauMs <= 0)
    return 1
  return 1 - Math.exp(-dt / (tauMs / 1000))
}

export const clamp1 = (value: number): number => Math.max(-1, Math.min(1, value))
