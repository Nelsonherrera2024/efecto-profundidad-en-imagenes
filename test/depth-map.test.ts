import { describe, expect, it } from 'vitest'
import { depthMapPath, jointBilateralUpsample, nearnessToRgba, normalizeDepth, resizeRgba, rgbaToNearness } from '../src/depth-map'

describe('normalizeDepth', () => {
  it('auto-ranges relative (inverse) depth to 0..1', () => {
    expect([
      ...normalizeDepth([2, 4, 6], { kind: 'relative' }),
    ]).toEqual([0, 0.5, 1])
  })

  it('ignores NaN and handles a flat map', () => {
    expect([
      ...normalizeDepth([1, Number.NaN, 3], { kind: 'relative' }),
    ]).toEqual([0, 0, 1])
    expect([
      ...normalizeDepth([5, 5], { kind: 'relative' }),
    ]).toEqual([0, 0])
  })

  it('maps metric depth with a log scale, near = 1', () => {
    const [near, mid, far] = normalizeDepth([
      1,
      Math.sqrt(10),
      10,
    ], { kind: 'metric', near: 1, far: 10 })
    expect(near).toBeCloseTo(1)
    expect(mid).toBeCloseTo(0.5)
    expect(far).toBeCloseTo(0)
  })
})

describe('depth map encoding', () => {
  it('round-trips through 8-bit grayscale', () => {
    const values = [0, 0.25, 0.5, 1]
    const back = rgbaToNearness(nearnessToRgba(values), values.length)
    back.forEach((v, i) => expect(v).toBeCloseTo(values[i]!, 2))
  })

  it('names maps after their image', () => {
    expect(depthMapPath('/a/fox.jpg')).toBe('/a/fox.depth.png')
    expect(depthMapPath('photo.v2.png', '.d.png')).toBe('photo.v2.d.png')
  })
})

describe('resizeRgba', () => {
  it('averages blocks when shrinking', () => {
    // 2×1 → 1×1: black and white average to grey.
    const out = resizeRgba([0, 0, 0, 255, 255, 255, 255, 255], 2, 1, 1, 1)
    expect([...out]).toEqual([128, 128, 128, 255])
  })
})

describe('jointBilateralUpsample', () => {
  it('snaps a soft depth edge to the colour edge', () => {
    // 4×1 depth with a soft ramp; 8×1 colour with a hard black/white edge at x = 4.
    const low = [0, 0.33, 0.66, 1]
    const rgba: number[] = []
    for (let x = 0; x < 8; x++) {
      rgba.push(...(x < 4
        ? [0, 0, 0, 255]
        : [255, 255, 255, 255]))
    }
    const high = jointBilateralUpsample(low, 4, 1, rgba, 8, 1)
    // Across the colour edge, depth jumps far more than within either side.
    const jump = high[4]! - high[3]!
    expect(jump).toBeGreaterThan(Math.abs(high[3]! - high[2]!) * 3)
    expect(jump).toBeGreaterThan(Math.abs(high[5]! - high[4]!) * 3)
  })

  it('returns the requested size', () => {
    expect(jointBilateralUpsample([0.5], 1, 1, [0, 0, 0, 255, 0, 0, 0, 255], 2, 1)).toHaveLength(2)
  })
})

describe('nearnessToRgba levels', () => {
  it('rounds to evenly spaced grays spanning 0..255', () => {
    const rgba = nearnessToRgba([0, 0.5, 1, 0.26], 4)
    expect([rgba[0], rgba[4], rgba[8], rgba[12]]).toEqual([0, 170, 255, 85])
    const grays = new Set(nearnessToRgba(Array.from({ length: 1000 }, (_, i) => i / 999), 64).filter((_, i) => i % 4 === 0))
    expect(grays.size).toBe(64)
  })
})
