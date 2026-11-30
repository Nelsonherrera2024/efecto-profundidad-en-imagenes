// Dev-only stage for the social image (?og) and the intro video (?video).
// Everything is a pure function of time: `promo.render(t)` sets every pointer and
// style, then waits for the elements to draw, so a capture script can step frames.
import type { ImgAutoParallaxElement } from 'img-auto-parallax'
import type { Photo } from '../src/gallery'
import { defineImgAutoParallax } from 'img-auto-parallax'
import { photos } from '../src/gallery'

defineImgAutoParallax()

const mode = new URLSearchParams(location.search).has('video')
  ? 'video'
  : 'og'
const SIZE = mode === 'video'
  ? [1920, 1080]
  : [1200, 630]
/** Length of the video, in seconds. */
const DURATION = 13

const stage = document.getElementById('stage')!
stage.style.width = `${SIZE[0]}px`
stage.style.height = `${SIZE[1]}px`

const elements: ImgAutoParallaxElement[] = []

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', html = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  node.innerHTML = html
  return node
}

function parallax(photo: Photo, attrs: Record<string, string> = {}): ImgAutoParallaxElement {
  const node = document.createElement('img-auto-parallax') as ImgAutoParallaxElement
  const all: Record<string, string> = {
    'src': photo.src,
    'src-depth': photo.src.replace(/\.jpg$/, '.depth.png'),
    'alt': photo.alt,
    'trigger': 'manual',
    'smoothing': '0',
    'strength': mode === 'video'
      ? '0.04'
      : '0.045',
    ...attrs,
  }
  for (const [name, value] of Object.entries(all))
    node.setAttribute(name, value)
  elements.push(node)
  return node
}

// ---- helpers for the timeline ----------------------------------------------------------

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (v: number): number => v * v * (3 - 2 * v)
/** 0 → 1 over [start, start + duration], eased. */
const ramp = (t: number, start: number, duration: number): number => smooth(clamp01((t - start) / duration))
/** Visible between `start` and `end`, with `fade`-second cross-fades. */
function window_(t: number, start: number, end: number, fade = 0.4): number {
  return Math.min(ramp(t, start, fade), 1 - ramp(t, end - fade, fade))
}

function reveal(node: HTMLElement, amount: number, rise = 18): void {
  node.style.opacity = String(amount)
  node.style.transform = `translateY(${(1 - amount) * rise}px)`
}

/** A slow figure-eight, phase in seconds, so every image moves on its own path. */
function sway(t: number, phase = 0, amount = 1): [number, number] {
  const a = (t + phase) * Math.PI * 2
  return [Math.sin(a / 3.4) * 0.9 * amount, Math.sin(a / 2.3) * 0.5 * amount]
}

// ---- the card (the video's last scene) -------------------------------------------------

/** A tag as highlighted code: `<name src="file">`. */
function tag(name: string, file: string): string {
  return `<span>&lt;<span class="tag">${name}</span> <span class="attr">src</span>=<span class="value">"${file}"</span>&gt;</span>`
}

function card(photo: Photo): { root: HTMLElement, image: ImgAutoParallaxElement } {
  const root = el('div', 'card')
  const text = el('div')
  text.append(
    el('h1', 'title', 'img-auto-parallax'),
    el('p', 'tagline', 'Any photo, with depth.<br>A drop-in &lt;img&gt; for the web.'),
    el('div', 'install', '<span class="prompt">$</span> pnpm add img-auto-parallax'),
    el('div', 'meta', '<span><strong>img-auto-parallax.vercel.app</strong></span><span>Powered by vgpu by Vercel</span>'),
  )
  const panel = el('div', 'panel')
  panel.append(el('div', 'panel-head', tag('img-auto-parallax', photo.name)))
  const frame = el('div', 'frame')
  const image = parallax(photo)
  frame.append(image)
  panel.append(frame)
  root.append(text, panel)
  return { root, image }
}

// ---- scenes ---------------------------------------------------------------------------

type Render = (t: number) => void
let render: Render

/** Length of one loop of the social image's animation, in seconds. */
const OG_LOOP = 5

if (mode === 'og') {
  // Before and after: a plain <img>, then the same photo as <img-auto-parallax>,
  // moving on a seamless loop (an animated GIF; frame 0 doubles as the still).
  const photo = photos['tokyo-street']
  const root = el('div', 'og')
  const head = el('div', 'og-head')
  head.append(
    el('h1', 'og-title', 'img-auto-parallax'),
    el('p', 'og-tagline', 'A drop-in &lt;img&gt; to enable depth and parallax effect for any photo, on device.'),
  )
  const before = el('div', 'panel')
  before.append(el('div', 'panel-head', tag('img', photo.name)))
  const plain = el('div', 'og-frame')
  const img = el('img')
  img.src = photo.src
  img.alt = photo.alt
  plain.append(img)
  before.append(plain)

  const after = el('div', 'panel')
  after.append(el('div', 'panel-head', tag('img-auto-parallax', photo.name)))
  const moving = el('div', 'og-frame')
  const image = parallax(photo, { strength: '0.035' })
  moving.append(image)
  after.append(moving)

  const row = el('div', 'og-row')
  row.append(before, el('div', 'og-arrow', '→'), after)
  root.append(head, row, el('div', 'og-url', 'img-auto-parallax.vercel.app'))
  stage.append(root)
  render = (t) => {
    // A figure-eight that starts at its widest point, so the first frame shows the shift.
    const a = (t / OG_LOOP + 0.25) * Math.PI * 2
    image.setPointer(Math.sin(a) * 0.75, Math.sin(a * 2) * 0.2)
  }
}
else {
  stage.style.setProperty('--u', '1.6px')

  // 1. One photo, full bleed: "Any photo, with depth."
  const s1 = el('div', 'scene')
  const s1Image = parallax(photos['tokyo-street'])
  const s1Caption = el('div', 'caption')
  const s1a = el('span', 'big', 'Any photo,')
  const s1b = el('span', 'big', 'with depth.')
  s1Caption.append(s1a, s1b)
  s1.append(s1Image, el('div', 'shade'), s1Caption)

  // 2. The depth map wipes in over the photo.
  const s2 = el('div', 'scene')
  const s2Image = parallax(photos['temple-path'])
  const s2Depth = parallax(photos['temple-path'], { view: 'depth' })
  const s2DepthLayer = el('div', 'layer')
  s2DepthLayer.append(s2Depth)
  const s2ImageLayer = el('div', 'layer')
  s2ImageLayer.append(s2Image)
  const s2Divider = el('div', 'divider')
  s2Divider.style.width = '2px'
  const s2Caption = el('div', 'caption')
  const s2a = el('span', 'big', 'Depth, estimated<br>on your GPU.')
  const s2b = el('span', 'small', 'WebGPU · no server · no API key')
  s2Caption.append(s2a, s2b)
  s2.append(s2ImageLayer, s2DepthLayer, s2Divider, el('div', 'shade'), s2Caption)

  // 3. Three photos, each on its own path: "A drop-in <img> for the web."
  const s3 = el('div', 'scene')
  const grid = el('div', 'grid')
  const s3Images = [photos.hilltop, photos.canyon, photos['arch-window']].map((photo) => {
    const tile = el('div', 'tile')
    const image = parallax(photo)
    tile.append(image)
    grid.append(tile)
    return image
  })
  const s3Caption = el('div', 'grid-caption')
  const s3a = el('span', 'big', 'A drop-in &lt;img&gt; for the web.')
  const s3b = el('span', 'small', '&lt;img-auto-parallax src="photo.jpg"&gt;')
  s3Caption.append(s3a, s3b)
  s3.append(grid, s3Caption)

  // 4. The card.
  const s4 = el('div', 'scene')
  const s4Card = card(photos['stockholm-metro'])
  s4.append(s4Card.root)
  const s4Parts = [...s4Card.root.firstElementChild!.children] as HTMLElement[]

  stage.append(s1, s2, s3, s4)

  render = (t) => {
    s1.style.opacity = String(window_(t, -1, 4.2))
    s1Image.setPointer(...sway(t, 0, ramp(t, 0.2, 1.2)))
    reveal(s1a, ramp(t, 0.5, 0.6))
    reveal(s1b, ramp(t, 1.3, 0.6))

    s2.style.opacity = String(window_(t, 3.8, 7.4))
    const wipe = 1 - 0.5 * ramp(t, 4.4, 1.6)
    s2DepthLayer.style.clipPath = `inset(0 ${(1 - wipe) * 100}% 0 0)`
    s2Divider.style.left = `calc(${wipe * 100}% - 1px)`
    s2Divider.style.opacity = String(wipe < 0.999
      ? 1
      : 0)
    // The depth layer starts covering everything, then slides back to reveal the photo.
    for (const image of [s2Image, s2Depth])
      image.setPointer(...sway(t, 1.1, 0.9))
    reveal(s2a, ramp(t, 4.5, 0.6))
    reveal(s2b, ramp(t, 5.1, 0.6))

    s3.style.opacity = String(window_(t, 7.0, 10.2))
    s3Images.forEach((image, index) => image.setPointer(...sway(t, index * 1.3 + 0.4, 0.95)))
    reveal(s3a, ramp(t, 7.4, 0.6))
    reveal(s3b, ramp(t, 7.9, 0.6))

    s4.style.opacity = String(window_(t, 9.8, DURATION + 1))
    s4Card.image.setPointer(...sway(t, 2.2, 0.9))
    s4Parts.forEach((part, index) => reveal(part, ramp(t, 10.1 + index * 0.22, 0.6), 24))
  }
}

const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => resolve()))

declare global {
  interface Window {
    promo: {
      size: number[]
      duration: number
      ready: () => Promise<boolean>
      render: (t: number) => Promise<void>
    }
  }
}

window.promo = {
  size: SIZE,
  duration: mode === 'og'
    ? OG_LOOP
    : DURATION,
  /** Resolves once every image has its depth (false if any failed). */
  async ready() {
    await document.fonts.ready
    for (;;) {
      const states = elements.map(element => element.state)
      if (states.some(state => state === 'error' || state === 'unsupported'))
        return false
      if (states.every(state => state === 'ready'))
        return true
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  },
  async render(t) {
    render(t)
    // One frame for the elements' ticks to draw, one more for the compositor.
    await frame()
    await frame()
    await frame()
  },
}
