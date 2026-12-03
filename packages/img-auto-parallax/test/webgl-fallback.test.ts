import type { PrecompiledFrame } from '../src/preprocess'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import * as depthCache from '../src/depth-cache'
import { defineImgAutoParallax } from '../src/index'
import * as runtime from '../src/runtime'
import * as webgl from '../src/webgl'

const photo = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const originalPart = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'part')

beforeAll(() => {
  // happy-dom has no `part` token list. A class token list supports the same add() operation.
  if (!originalPart) {
    Object.defineProperty(HTMLElement.prototype, 'part', {
      configurable: true,
      get() { return this.classList },
    })
  }
  defineImgAutoParallax()
})

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true)
  // happy-dom does not deliver intersection entries. These photos start in the viewport.
  vi.stubGlobal('IntersectionObserver', class extends IntersectionObserver {
    constructor(private notify: IntersectionObserverCallback) { super(notify) }
    override observe(target: Element): void {
      this.notify([
        { target, isIntersecting: true } as IntersectionObserverEntry,
      ], this)
    }
  })
})

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

afterAll(() => {
  if (!originalPart)
    Reflect.deleteProperty(HTMLElement.prototype, 'part')
})

function mockWebGLPhoto(api = false) {
  vi.spyOn(runtime, 'hasWebGpu').mockReturnValue(api)
  vi.spyOn(runtime, 'getRenderGpu').mockRejectedValue(new Error('No adapter'))
  const renderer = {
    setDepth: vi.fn(),
    draw: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  }
  vi.spyOn(webgl, 'createWebGLRenderer').mockReturnValue(renderer)
  // Supply a decoded frame so the component can take its normal cache-hit path without a GPU or decoder.
  const frame: PrecompiledFrame = {
    nearness: new Float32Array([1]),
    depthSize: [1, 1],
    rgba: new Uint8ClampedArray(4),
    colourSize: [1, 1],
  }
  vi.spyOn(depthCache, 'getDepth').mockResolvedValue({ kind: 'precompiled', frame })
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)

  const image = document.createElement('img-auto-parallax')
  image.src = photo
  image.srcDepth = '/photo.depth.png'
  image.trigger = 'manual'
  image.smoothing = 0
  return { image, renderer, frame }
}

it.each([
  { reason: 'no WebGPU API', api: false },
  { reason: 'no WebGPU adapter', api: true },
])('renders a precompiled photo with $reason and releases WebGL on disconnect', async ({ api }) => {
  const { image, renderer, frame } = mockWebGLPhoto(api)
  document.body.append(image)
  await vi.waitFor(() => expect(image.state).toBe('ready'))
  expect(renderer.setDepth).toHaveBeenCalledWith(frame)
  image.setPointer(0.75, -0.5)
  await vi.waitFor(() => expect(renderer.draw).toHaveBeenLastCalledWith(expect.objectContaining({
    pointer: [0.75, -0.5],
  })))
  expect(image.stats.frames).toBeGreaterThan(0)
  image.remove()
  expect(renderer.dispose).toHaveBeenCalledOnce()
})

it('keeps the plain photo without a depth map when WebGPU is unavailable', () => {
  vi.spyOn(runtime, 'hasWebGpu').mockReturnValue(false)
  const create = vi.spyOn(webgl, 'createWebGLRenderer')
  const image = document.createElement('img-auto-parallax')
  image.src = photo
  document.body.append(image)
  expect(image.state).toBe('unsupported')
  expect(image.shadowRoot!.querySelector('img')!.src).toBe(photo)
  expect(create).not.toHaveBeenCalled()
})

it('falls back to unsupported when switching away from the image layer or losing WebGL context', async () => {
  const { image, renderer } = mockWebGLPhoto()
  document.body.append(image)
  await vi.waitFor(() => expect(image.state).toBe('ready'))

  image.layer = 'foreground'
  expect(image.state).toBe('unsupported')
  expect(renderer.dispose).toHaveBeenCalledTimes(1)

  image.layer = 'image'
  await vi.waitFor(() => expect(image.state).toBe('ready'))

  const canvas = image.shadowRoot!.querySelector('canvas')!
  canvas.dispatchEvent(new Event('webglcontextlost'))
  expect(image.state).toBe('unsupported')
  expect(renderer.dispose).toHaveBeenCalledTimes(2)
})
