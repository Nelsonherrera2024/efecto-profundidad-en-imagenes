import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCache, dequantizeNearness, quantizeNearness, readDepthMap, readModel, writeDepthMap, writeModel } from '../src/storage'

afterEach(async () => {
  sessionStorage.clear()
  await clearCache()
})

describe('depth map storage', () => {
  it('quantizes nearness to 8 bits and back', () => {
    const map = quantizeNearness([0, 0.5, 1, 2, -1, Number.NaN], 3, 2)
    expect([...map.data]).toEqual([0, 128, 255, 255, 0, 0])
    const nearness = dequantizeNearness(map)
    expect(nearness[1]).toBeCloseTo(0.5, 2)
    expect(nearness[2]).toBe(1)
  })

  it('round-trips through sessionStorage', async () => {
    const map = quantizeNearness([0, 0.25, 0.75, 1], 2, 2)
    await writeDepthMap('session', 'fastdepth 518 /a.jpg', map)
    expect(await readDepthMap('session', 'fastdepth 518 /a.jpg')).toEqual(map)
    expect(await readDepthMap('session', 'fastdepth 392 /a.jpg')).toBeUndefined()
    expect(await readDepthMap('none', 'fastdepth 518 /a.jpg')).toBeUndefined()
  })

  it('ignores corrupt entries', async () => {
    await writeDepthMap('session', 'k', quantizeNearness([1], 1, 1))
    const name = Object.keys(sessionStorage).find(key => key.startsWith('img-auto-parallax:'))!
    sessionStorage.setItem(name, '{"width":4,"height":4,"data":"AA=="}')
    expect(await readDepthMap('session', 'k')).toBeUndefined()
  })

  it('clearCache removes stored depth maps but not other keys', async () => {
    sessionStorage.setItem('other', '1')
    await writeDepthMap('session', 'k', quantizeNearness([1], 1, 1))
    await clearCache()
    expect(await readDepthMap('session', 'k')).toBeUndefined()
    expect(sessionStorage.getItem('other')).toBe('1')
  })
})

describe('model storage', () => {
  it('never throws when storage is unavailable', async () => {
    await expect(writeModel('indexeddb', 'fastdepth', '/m.onnx', new Uint8Array([1]))).resolves.toBeUndefined()
    await expect(writeModel('cache-api', 'fastdepth', '/m.onnx', new Uint8Array([1]))).resolves.toBeUndefined()
    // happy-dom has neither IndexedDB nor CacheStorage: nothing is found, nothing breaks.
    if (typeof indexedDB === 'undefined')
      expect(await readModel('indexeddb', 'fastdepth', '/m.onnx')).toBeUndefined()
    expect(await readModel('none', 'fastdepth', '/m.onnx')).toBeUndefined()
  })
})

describe('model slots', () => {
  function fakeCaches(): Map<string, Response> {
    const entries = new Map<string, Response>()
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (key: string) => entries.get(key)?.clone(),
        put: async (key: string, response: Response) => void entries.set(key, response),
      }),
      delete: async () => entries.clear(),
    })
    return entries
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps one copy per model: a new version replaces the old', async () => {
    const entries = fakeCaches()
    await writeModel('cache-api', 'fastdepth', '/assets/fastdepth-aaaa.onnx', new Uint8Array([1]))
    expect([
      ...(await readModel('cache-api', 'fastdepth', '/assets/fastdepth-aaaa.onnx'))!,
    ]).toEqual([1])

    // a release with a new hashed URL misses, then takes over the slot
    expect(await readModel('cache-api', 'fastdepth', '/assets/fastdepth-bbbb.onnx')).toBeUndefined()
    await writeModel('cache-api', 'fastdepth', '/assets/fastdepth-bbbb.onnx', new Uint8Array([2]))
    expect(entries.size).toBe(1)
    expect(await readModel('cache-api', 'fastdepth', '/assets/fastdepth-aaaa.onnx')).toBeUndefined()
    expect([
      ...(await readModel('cache-api', 'fastdepth', '/assets/fastdepth-bbbb.onnx'))!,
    ]).toEqual([2])

    // other models have slots of their own
    await writeModel('cache-api', 'depth-anything', '/assets/da.onnx', new Uint8Array([3]))
    expect(entries.size).toBe(2)
  })
})
