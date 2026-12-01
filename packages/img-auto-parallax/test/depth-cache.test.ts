import type { CachedDepth } from '../src/depth-cache'
import { describe, expect, it, vi } from 'vitest'
import { forgetDepth, getDepth, isDisposed } from '../src/depth-cache'

vi.mock('vgpu', () => ({
  compute: () => ({}),
}))

function precompiled(bytes: number): CachedDepth {
  return {
    kind: 'precompiled',
    frame: {
      nearness: new Float32Array(bytes / 8),
      depthSize: [1, 1],
      rgba: new Uint8ClampedArray(bytes / 2),
      colourSize: [1, 1],
    },
  }
}

describe('depth cache', () => {
  it('estimates once per key, also for concurrent requests', async () => {
    const create = vi.fn(async () => precompiled(16))
    const [a, b] = await Promise.all([
      getDepth('once', create),
      getDepth('once', create),
    ])
    expect(await getDepth('once', create)).toBe(a)
    expect(b).toBe(a)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('does not keep failures', async () => {
    const create = vi.fn()
      .mockRejectedValueOnce(new Error('cors'))
      .mockResolvedValueOnce(precompiled(16))
    await expect(getDepth('retry', create)).rejects.toThrow('cors')
    await expect(getDepth('retry', create)).resolves.toBeDefined()
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('forgets on request, and evicts the least recently used over budget', async () => {
    const first = await getDepth('forget', async () => precompiled(16))
    forgetDepth('forget')
    expect(isDisposed(first)).toBe(true)
    expect(await getDepth('forget', async () => precompiled(16))).not.toBe(first)

    const mb = 1024 * 1024
    const old = await getDepth('old', async () => precompiled(60 * mb))
    const kept = await getDepth('kept', async () => precompiled(30 * mb))
    await getDepth('old', async () => precompiled(16)) // touch: now the most recent
    await getDepth('new', async () => precompiled(30 * mb))
    expect(isDisposed(kept)).toBe(true)
    expect(isDisposed(old)).toBe(false)
  })
})
