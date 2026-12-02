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
  image.smoothing = 0
  return { image, renderer, frame }
}

it.each([
  { reason: 'no WebGPU API', api: false },
  { reason: 'no WebGPU adapter', api: true },
])('renders a precompiled photo with $reason and releases WebGL on disconnect', async ({ api }) => {
  const { image, renderer, frame } = mockWebGLPhoto(api)
  image.trigger = 'manual'
  document.body.append(image)
  await vi.waitFor(() => expect(image.state).toBe('ready'))
  expect(renderer.setDepth).toHaveBeenCalledWith(frame)
  image.setPointer(0.75, -0.5)
  await vi.waitFor(() => expect(renderer.draw).toHaveBeenLastCalledWith(expect.objectContaining({
    pointer: [0.75, -0.5],
  })))
  expect(image.trigger).toBe('manual')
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

/** Stub the browser capabilities and geometry, leaving input subscriptions and rendering frames intact. */
async function mountScrollPhoto({ coarse = true, reduced = false, trigger }: {
  coarse?: boolean
  reduced?: boolean
  trigger?: string
} = {}) {
  const matchMedia = window.matchMedia.bind(window)
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)')
  Object.defineProperty(motionPreference, 'matches', {
    get: () => reduced,
  })
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
    if (query === motionPreference.media)
      return motionPreference
    const result = matchMedia(query)
    if (query === '(hover: none) and (pointer: coarse)')
      Object.defineProperty(result, 'matches', { value: coarse })
    return result
  })
  vi.stubGlobal('innerWidth', 400)
  vi.stubGlobal('innerHeight', 800)
  const { image } = mockWebGLPhoto()
  if (trigger)
    image.trigger = trigger
  const scroller = document.createElement('section')
  scroller.append(image)
  // Centred horizontally (left=100, width=200 in 400px viewport) so vertical scrolls move y cleanly.
  const rect = vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 500, 200, 200))
  document.body.append(scroller)
  await vi.waitFor(() => expect(image.state).toBe('ready'))
  const pointer = () => ['x', 'y'].map(axis => Number(image.style.getPropertyValue(`--img-auto-parallax-${axis}`)))
  async function scroll(top: number, target: EventTarget = document) {
    rect.mockReturnValue(new DOMRect(100, top, 200, 200))
    target.dispatchEvent(new Event('scroll'))
    // Scroll input and the element's drawing loop each run on an animation frame.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }
  return {
    image,
    pointer,
    scroll,
    setReducedMotion(value: boolean) {
      reduced = value
      motionPreference.dispatchEvent(new Event('change'))
    },
    scroller,
    rect,
  }
}

it('scrolls photos by default on a touch device without any orientation API', async () => {
  vi.stubGlobal('DeviceOrientationEvent', Event)
  Reflect.deleteProperty(window, 'DeviceOrientationEvent')
  expect('DeviceOrientationEvent' in window).toBe(false)

  const { image, pointer, scroll, scroller, rect } = await mountScrollPhoto()
  expect(image.hasAttribute('trigger')).toBe(false)
  expect(pointer()).toEqual([0, 0])
  // travel = (800 + 200) / 2 = 500; centre = top + 100; offset = (top - 300) / 500.
  await scroll(500)
  expect(pointer()).toEqual([0, 0.4])
  await scroll(300)
  expect(pointer()).toEqual([0, 0])
  await scroll(800)
  expect(pointer()).toEqual([0, 1])
  await scroll(-200)
  expect(pointer()).toEqual([0, -1])
  await scroll(100, scroller)
  expect(pointer()).toEqual([0, -0.4])

  rect.mockClear()
  image.remove()
  expect(pointer()).toEqual([0, 0])
  await scroll(500)
  expect(rect).not.toHaveBeenCalled()
  scroller.append(image)
  await vi.waitFor(() => expect(image.state).toBe('ready'))
  await scroll(500)
  expect(pointer()).toEqual([0, 0.4])
})

it('keeps scrolling while gyro readings are missing and lets the first valid reading take over', async () => {
  vi.stubGlobal('DeviceOrientationEvent', Event)
  const { pointer, scroll } = await mountScrollPhoto()
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: null, gamma: 0 }))
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: 20, gamma: Number.NaN }))
  await scroll(500)
  expect(pointer()).toEqual([0, 0.4])
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: 20, gamma: 5 }))
  await scroll(100)
  expect(pointer()).toEqual([0, 0])
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: 20, gamma: 15 }))
  await scroll(500)
  expect(pointer()[0]).toBeGreaterThan(0.5)
  expect(pointer()[1]).toBe(0)
})

it('keeps explicit scroll active even after gyro readings arrive', async () => {
  vi.stubGlobal('DeviceOrientationEvent', Event)
  const { pointer, scroll } = await mountScrollPhoto({ trigger: 'auto scroll' })
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: 20, gamma: 5 }))
  await scroll(500)
  expect(pointer()).toEqual([0, 0.4])
})

it.each([
  'gyro',
  'hover',
  'both',
  'self-hover',
  'page-hover',
  'manual',
])('ignores scrolling for explicit %s input', async (trigger) => {
  const { pointer, scroll } = await mountScrollPhoto({ trigger })
  await scroll(500)
  expect(pointer()).toEqual([0, 0])
})

it('preserves desktop hover and ignores scrolling', async () => {
  const { image, pointer, scroll } = await mountScrollPhoto({ coarse: false })
  image.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: 250, clientY: 600 }))
  await scroll(100)
  expect(pointer()).toEqual([0.5, 0])
})

it('respects reduced motion when choosing the scroll fallback', async () => {
  const { pointer, scroll, setReducedMotion } = await mountScrollPhoto({ reduced: true })
  await scroll(500)
  expect(pointer()).toEqual([0, 0])
  setReducedMotion(false)
  await scroll(500)
  expect(pointer()).toEqual([0, 0.4])
  setReducedMotion(true)
  await vi.waitFor(() => expect(pointer()).toEqual([0, 0]))
  await scroll(100)
  expect(pointer()).toEqual([0, 0])
})
