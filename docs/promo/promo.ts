// Dev-only stage for the social image (?og) and the intro video (?video).
// Everything is a pure function of time: `promo.render(t)` sets every pointer and
// style, then waits for the elements to draw, so a capture script can step frames.
import type { ImgAutoParallaxElement } from 'img-auto-parallax'
import type { Photo } from '../src/gallery'
import { defineImgAutoParallax } from 'img-auto-parallax'
import { photos } from '../src/gallery'
import { COUNT, cut, SLICE_NAMES } from '../src/slices'

defineImgAutoParallax()

const mode = new URLSearchParams(location.search).has('video')
  ? 'video'
  : 'og'
const SIZE = mode === 'video'
  ? [1920, 1080]
  : [1200, 630]
/** Length of the video, in seconds. */
const DURATION = 28.6

const stage = document.getElementById('stage')!
stage.style.width = `${SIZE[0]}px`
stage.style.height = `${SIZE[1]}px`

const elements: ImgAutoParallaxElement[] = []
/** Other work `ready()` waits for (the depth slices). */
const pending: Promise<unknown>[] = []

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
      ? '0.03'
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
/** Like `ramp`, with a gentler start and finish (smootherstep). */
function glide(t: number, start: number, duration: number): number {
  const v = clamp01((t - start) / duration)
  return v * v * v * (v * (6 * v - 15) + 10)
}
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
  return [Math.sin(a / 6.8) * 0.75 * amount, Math.sin(a / 4.8) * 0.3 * amount]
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
    el('p', 'og-tagline', 'An &lt;img&gt; drop-in WebComponent that brings any photo to life with depth and parallax effects, right on the device.'),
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

  // Scene start times, in seconds; each cross-fades into the next over 0.4 s.
  /** When the tag finishes typing and the photo comes alive. */
  const LIVE = 2.9
  const S2 = 7.8
  const SP = 13.0
  const S3 = 18.6
  const S4 = 23.4

  // 1. A plain <img> becomes <img-auto-parallax>, and a cursor steers it:
  //    "Any photo, with depth."
  const s1 = el('div', 'scene intro')
  const s1Panel = el('div', 'panel intro-panel')
  const s1Head = el('div', 'panel-head')
  const s1Tag = el('span')
  const s1Status = el('span', 'intro-status')
  s1Head.append(s1Tag, s1Status)
  const s1Frame = el('div', 'intro-frame')
  const s1Image = parallax(photos['tokyo-street'], { 'focus-blur': '0' })
  const cursor = el('div', 'cursor', '<svg viewBox="0 0 24 24" width="56" height="56"><path d="M5 2.5 L5 19.5 L9.6 15.3 L12.6 22 L15.6 20.7 L12.7 14.2 L19 14.2 Z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>')
  s1Frame.append(s1Image, cursor)
  s1Panel.append(s1Head, s1Frame)
  const s1Caption = el('div', 'intro-caption')
  const s1a = el('span', 'big', 'Any photo,')
  const s1b = el('span', 'big', 'with depth.')
  s1Caption.append(s1a, s1b)
  s1.append(s1Caption, s1Panel)

  /** "img" types into "img-auto-parallax" over [start, start + duration]. */
  const SUFFIX = '-auto-parallax'
  function tagAt(t: number, start: number, duration: number): void {
    const typed = Math.round(clamp01((t - start) / duration) * SUFFIX.length)
    const typing = t >= start - 0.3 && t < start + duration + 0.3
    const caret = typing && Math.floor(t * 4) % 2 === 0
      ? '<span class="caret"></span>'
      : ''
    s1Tag.innerHTML = `&lt;<span class="tag">img${SUFFIX.slice(0, typed)}${caret}</span> <span class="attr">src</span>=<span class="value">"${photos['tokyo-street'].name}"</span>&gt;`
    const live = typed === SUFFIX.length
    s1Status.innerHTML = live
      ? '<span class="dot live"></span>live'
      : '<span class="dot"></span>plain image'
  }

  /** Where the cursor is over the photo (0..1), entering from the lower right. */
  function cursorAt(t: number): [number, number] {
    const k = (t - LIVE) * Math.PI * 2
    const path: [number, number] = [0.5 + 0.3 * Math.sin(k / 6), 0.52 + 0.2 * Math.sin(k / 4.4 + 0.5)]
    const enter = glide(t, LIVE, 1.8)
    return [1.08 + (path[0] - 1.08) * enter, 1.1 + (path[1] - 1.1) * enter]
  }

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

  // 2b. The photo pulled apart into its depth slices, then folded back together.
  const sp = el('div', 'scene pulled')
  const spCaption = el('div', 'pulled-caption')
  const spa = el('span', 'big', 'Near to far,')
  const spb = el('span', 'big', 'pulled apart.')
  const spc = el('span', 'small', '5 depth slices · gaps filled')
  spCaption.append(spa, spb, spc)
  const spStage = el('div', 'pulled-stage')
  const spSlices: HTMLElement[] = []
  const spTags: HTMLElement[] = []
  pending.push(cut(photos.bench, 1600).then((slices) => {
    slices.forEach((slice, index) => {
      const plate = el('div', 'pulled-slice')
      const img = el('img')
      img.src = slice.filled
      const label = el('span', 'pulled-tag', `${String(index + 1).padStart(2, '0')} · ${SLICE_NAMES[index]}`)
      plate.append(img, label)
      plate.style.zIndex = String(COUNT - index)
      spStage.append(plate)
      spSlices.push(plate)
      spTags.push(label)
    })
    return Promise.all([
      ...spStage.querySelectorAll('img'),
    ].map(img => img.decode()))
  }))
  sp.append(spCaption, spStage)

  // 3. Three photos, each on its own path: "A drop-in <img> for the web."
  const s3 = el('div', 'scene')
  const grid = el('div', 'grid')
  const s3Images = [photos.umbrellas, photos['lantern-alley'], photos['arch-window']].map((photo) => {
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
  const s4Card = card(photos['living-room'])
  s4.append(s4Card.root)
  const s4Parts = [...s4Card.root.firstElementChild!.children] as HTMLElement[]

  stage.append(s1, s2, sp, s3, s4)

  render = (t) => {
    s1.style.opacity = String(window_(t, -1, S2 + 0.4))
    reveal(s1a, ramp(t, 0.4, 0.6))
    reveal(s1b, ramp(t, 1.0, 0.6))
    tagAt(t, 1.8, 0.9)
    const [u, v] = cursorAt(t)
    cursor.style.left = `${u * 100}%`
    cursor.style.top = `${v * 100}%`
    cursor.style.opacity = String(ramp(t, LIVE, 0.5))
    // Until the tag is live it is a plain image: still and sharp. Then motion and
    // focus ease in together while the cursor arrives.
    const live = glide(t, LIVE, 1.7)
    const cu = clamp01(u)
    const cv = clamp01(v)
    s1Image.setAttribute('focus-blur', (0.3 * live).toFixed(3))
    s1Image.setPointer((cu * 2 - 1) * live, (cv * 2 - 1) * live)

    s2.style.opacity = String(window_(t, S2, SP + 0.4))
    const wipe = 1 - 0.5 * ramp(t, S2 + 0.6, 2.2)
    s2DepthLayer.style.clipPath = `inset(0 ${(1 - wipe) * 100}% 0 0)`
    s2Divider.style.left = `calc(${wipe * 100}% - 1px)`
    s2Divider.style.opacity = String(wipe < 0.999
      ? 1
      : 0)
    // The depth layer starts covering everything, then slides back to reveal the photo.
    for (const image of [s2Image, s2Depth])
      image.setPointer(...sway(t, 1.1, 0.9))
    reveal(s2a, ramp(t, S2 + 0.7, 0.6))
    reveal(s2b, ramp(t, S2 + 1.3, 0.6))

    sp.style.opacity = String(window_(t, SP, S3 + 0.4))
    {
      const local = t - SP
      // Flat for a beat, explode, drift around, then fold back into the photo.
      const e = glide(local, 0.7, 1.8) * (1 - glide(local, 4.1, 1.1))
      const rotateY = (-40 + 10 * Math.sin(local * 0.8)) * e
      const rotateX = (9 + 4 * Math.cos(local * 0.6)) * e
      const width = spStage.clientWidth
      spSlices.forEach((plate, index) => {
        const z = ((COUNT - 1) / 2 - index) * 0.19 * width * e
        plate.style.transform = `scale(${1 - 0.28 * e}) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(${z}px)`
        plate.classList.toggle('outlined', e > 0.02)
      })
      for (const tag of spTags)
        tag.style.opacity = String(Math.min(1, e * 1.6))
      reveal(spa, ramp(t, SP + 0.4, 0.6))
      reveal(spb, ramp(t, SP + 1.0, 0.6))
      reveal(spc, ramp(t, SP + 1.6, 0.6))
    }

    s3.style.opacity = String(window_(t, S3, S4 + 0.4))
    s3Images.forEach((image, index) => image.setPointer(...sway(t, index * 1.3 + 0.4, 0.95)))
    reveal(s3a, ramp(t, S3 + 0.4, 0.6))
    reveal(s3b, ramp(t, S3 + 0.9, 0.6))

    s4.style.opacity = String(window_(t, S4, DURATION + 1))
    s4Card.image.setPointer(...sway(t, 2.2, 0.9))
    s4Parts.forEach((part, index) => reveal(part, ramp(t, S4 + 0.3 + index * 0.22, 0.6), 24))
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
        return Promise.all(pending).then(() => true, () => false)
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
