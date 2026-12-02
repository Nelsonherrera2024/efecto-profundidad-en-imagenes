import type { DepthProcessor, ModelSession, ParallaxMotion, ParallaxRenderer, ParallaxViewport } from 'img-auto-parallax/primitives'
import type { Gpu } from 'vgpu'
import type { LabController } from './video-lab'
import {
  createDepthProcessor,
  createParallaxMotion,
  createParallaxRenderer,
  createParallaxViewport,
  getModelSession,
  getRenderGpu,
  hasWebGpu,
} from 'img-auto-parallax/primitives'

type CaptureMode = 'webgpu-draw' | 'webgpu-copy' | 'fallback'
type DepthMode = 'dom' | 'model'

interface DrawableCanvas extends HTMLCanvasElement {
  layoutSubtree?: boolean
  requestPaint?: () => void
  getElementImageDefaultSize?: (element: Element) => { width: number, height: number }
  updateElementGeometry?: (element: Element, options?: { canvasTransform?: DOMMatrix, preserveHitTestOrder?: boolean }) => void
}

interface DrawableQueue extends GPUQueue {
  drawElementImageToTexture?: (
    source: { source: Element },
    destination: { texture: GPUTexture, size?: { width: number, height: number }, premultipliedAlpha?: boolean },
  ) => void
  copyElementImageToTexture?: (
    source: Element,
    destinationOrWidth: { texture: GPUTexture, premultipliedAlpha?: boolean } | number,
    height?: number,
    destination?: { texture: GPUTexture },
  ) => void
}

interface AccentTheme {
  id: string
  primary: string
  secondary: string
  soft: string
  line: string
}

const ACCENTS: readonly AccentTheme[] = [
  {
    id: 'cyan',
    primary: '#38bdf8',
    secondary: '#6366f1',
    soft: 'rgba(56, 189, 248, 0.22)',
    line: 'rgba(56, 189, 248, 0.52)',
  },
  {
    id: 'violet',
    primary: '#a855f7',
    secondary: '#ec4899',
    soft: 'rgba(168, 85, 247, 0.24)',
    line: 'rgba(192, 132, 252, 0.54)',
  },
  {
    id: 'rose',
    primary: '#fb7185',
    secondary: '#f97316',
    soft: 'rgba(251, 113, 133, 0.24)',
    line: 'rgba(251, 113, 133, 0.54)',
  },
  {
    id: 'amber',
    primary: '#fbbf24',
    secondary: '#f59e0b',
    soft: 'rgba(251, 191, 36, 0.22)',
    line: 'rgba(251, 191, 36, 0.52)',
  },
]

interface Track {
  title: string
  artist: string
  duration: number
  glyph: string
}

const TRACKS: readonly Track[] = [
  {
    title: 'Midnight WebGPU',
    artist: 'vgpu · 124 bpm',
    duration: 168,
    glyph: '◈',
  },
  {
    title: 'Depth Field Drift',
    artist: 'onnx · 98 bpm',
    duration: 195,
    glyph: '◎',
  },
  {
    title: 'Glass Subtree',
    artist: 'canvas · 112 bpm',
    duration: 134,
    glyph: '✦',
  },
]

const SCENE_W = 720
const SCENE_H = 450

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function detectCaptureMode(gpu: Gpu, canvas: DrawableCanvas): CaptureMode {
  const hasCanvasSubtree = 'layoutSubtree' in canvas || (canvas.getAttribute('content') === 'drawable' && 'requestPaint' in canvas)
  const queue = gpu.device.queue.gpu as DrawableQueue
  if (hasCanvasSubtree && typeof queue.drawElementImageToTexture === 'function')
    return 'webgpu-draw'
  if (hasCanvasSubtree && typeof queue.copyElementImageToTexture === 'function')
    return 'webgpu-copy'
  return 'fallback'
}

const MODE_LABEL: Record<CaptureMode, string> = {
  'webgpu-draw': 'native WebGPU drawElementImageToTexture',
  'webgpu-copy': 'native WebGPU copyElementImageToTexture',
  'fallback': 'interactive DOM fallback (enable #canvas-draw-element for native)',
}

/**
 * Measure an element's box relative to `root`'s top-left corner in CSS pixels.
 */
function measureBox(el: HTMLElement, rootRect: DOMRect): { x: number, y: number, w: number, h: number, r: number } {
  const rect = el.getBoundingClientRect()
  return {
    x: rect.left - rootRect.left,
    y: rect.top - rootRect.top,
    w: rect.width,
    h: rect.height,
    r: Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
  }
}

/**
 * Rasterize a crisp synthetic 0..1 nearness map from real `[data-depth]` DOM elements
 * using their live layout rects and computed `border-radius`.
 */
function rasterizeDomDepth(root: HTMLElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, dpr: number): void {
  const rootRect = root.getBoundingClientRect()
  const cssW = Math.max(1, rootRect.width || SCENE_W)
  const cssH = Math.max(1, rootRect.height || SCENE_H)
  const w = Math.max(1, Math.round(cssW * dpr))
  const h = Math.max(1, Math.round(cssH * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = 'rgb(0, 0, 0)'
  ctx.fillRect(0, 0, cssW, cssH)

  const layers = [
    ...root.querySelectorAll<HTMLElement>('[data-depth]'),
  ]
    .map(el => ({
      el,
      depth: Math.max(0, Math.min(1, Number(el.dataset.depth) || 0)),
    }))
    .sort((a, b) => a.depth - b.depth)

  for (const { el, depth } of layers) {
    const b = measureBox(el, rootRect)
    if (b.w <= 0 || b.h <= 0)
      continue
    const gray = Math.round(depth * 255)
    ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`
    ctx.beginPath()
    ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(b.r, b.w / 2, b.h / 2))
    ctx.fill()
  }
  ctx.restore()
}

interface FallbackRenderState {
  accent: AccentTheme
  hovered: HTMLElement | null
  focused: HTMLElement | null
  now: number
}

/**
 * Fallback DOM rasterizer for browsers without HTML-in-Canvas enabled yet:
 * reads live geometry, text, checkboxes, slider value, input focus/caret, hover highlights,
 * and animated EQ bar heights straight from the real interactive DOM subtree.
 */
function rasterizeFallbackDom(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  dpr: number,
  state: FallbackRenderState,
): void {
  const rootRect = root.getBoundingClientRect()
  const cssW = Math.max(1, rootRect.width || SCENE_W)
  const cssH = Math.max(1, rootRect.height || SCENE_H)
  const w = Math.max(1, Math.round(cssW * dpr))
  const h = Math.max(1, Math.round(cssH * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const { accent, hovered, focused, now } = state

  const boxOf = (el: HTMLElement | null): ReturnType<typeof measureBox> | null => el
    ? measureBox(el, rootRect)
    : null
  const isHover = (el: HTMLElement | null): boolean => !!el && !!hovered && (el === hovered || el.contains(hovered))

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)

  // 1. Main glass window
  const winEl = root.querySelector<HTMLElement>('.sp-window')
  const win = boxOf(winEl)
  if (win) {
    const grad = ctx.createLinearGradient(win.x, win.y, win.x + win.w, win.y + win.h)
    grad.addColorStop(0, 'rgba(22, 25, 38, 0.94)')
    grad.addColorStop(1, 'rgba(11, 13, 20, 0.96)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(win.x, win.y, win.w, win.h, win.r)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // Top bar separator
  const topbar = boxOf(root.querySelector<HTMLElement>('.sp-topbar'))
  if (topbar && win) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)'
    ctx.beginPath()
    ctx.roundRect(topbar.x, topbar.y, topbar.w, topbar.h, [win.r, win.r, 0, 0])
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.beginPath()
    ctx.moveTo(topbar.x, topbar.y + topbar.h)
    ctx.lineTo(topbar.x + topbar.w, topbar.y + topbar.h)
    ctx.stroke()
  }

  // Traffic lights
  for (const light of root.querySelectorAll<HTMLElement>('.sp-light')) {
    const b = boxOf(light)!
    ctx.fillStyle = light.classList.contains('red')
      ? '#fb7185'
      : light.classList.contains('amber')
        ? '#fbbf24'
        : '#34d399'
    ctx.beginPath()
    ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, Math.PI * 2)
    ctx.fill()
  }

  // Window title
  const winTitleEl = root.querySelector<HTMLElement>('.sp-win-title')
  const winTitle = boxOf(winTitleEl)
  if (winTitle && winTitleEl) {
    ctx.fillStyle = '#fafafa'
    ctx.font = '600 13px Geist, ui-sans-serif, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(winTitleEl.textContent?.trim() ?? '', winTitle.x, winTitle.y + winTitle.h / 2)
  }

  // Accent swatches
  for (const swatch of root.querySelectorAll<HTMLElement>('.sp-swatch')) {
    const b = boxOf(swatch)!
    const theme = ACCENTS.find(a => a.id === swatch.dataset.accent) ?? accent
    const radius = b.w / 2 * (isHover(swatch)
      ? 1.12
      : 1)
    ctx.fillStyle = theme.primary
    ctx.beginPath()
    ctx.arc(b.x + b.w / 2, b.y + b.h / 2, radius, 0, Math.PI * 2)
    ctx.fill()
    if (swatch.classList.contains('active')) {
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }

  // 2. Cards
  for (const cardEl of root.querySelectorAll<HTMLElement>('.sp-card')) {
    const b = boxOf(cardEl)!
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)'
    ctx.beginPath()
    ctx.roundRect(b.x, b.y, b.w, b.h, b.r)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // Player artwork + track metadata
  const artEl = root.querySelector<HTMLElement>('.sp-art')
  const art = boxOf(artEl)
  if (art && artEl) {
    const grad = ctx.createLinearGradient(art.x, art.y, art.x + art.w, art.y + art.h)
    grad.addColorStop(0, accent.primary)
    grad.addColorStop(1, accent.secondary)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(art.x, art.y, art.w, art.h, art.r)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)'
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.font = '700 18px "Geist Mono", ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(artEl.textContent?.trim() ?? '', art.x + art.w / 2, art.y + art.h / 2)
    ctx.textAlign = 'left'
  }

  const trackTitleEl = root.querySelector<HTMLElement>('.sp-track-title')
  const trackTitle = boxOf(trackTitleEl)
  if (trackTitle && trackTitleEl) {
    ctx.fillStyle = '#ffffff'
    ctx.font = '600 14px Geist, ui-sans-serif, system-ui, sans-serif'
    ctx.textBaseline = 'top'
    ctx.fillText(trackTitleEl.textContent?.trim() ?? '', trackTitle.x, trackTitle.y + 1)
  }

  const trackArtistEl = root.querySelector<HTMLElement>('.sp-track-artist')
  const trackArtist = boxOf(trackArtistEl)
  if (trackArtist && trackArtistEl) {
    ctx.fillStyle = '#a1a1aa'
    ctx.font = '400 11px "Geist Mono", ui-monospace, monospace'
    ctx.textBaseline = 'top'
    ctx.fillText(trackArtistEl.textContent?.trim() ?? '', trackArtist.x, trackArtist.y + 1)
  }

  // Equalizer box + live bars
  const eq = boxOf(root.querySelector<HTMLElement>('.sp-eq'))
  if (eq) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)'
    ctx.beginPath()
    ctx.roundRect(eq.x, eq.y, eq.w, eq.h, eq.r)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.stroke()

    for (const barEl of root.querySelectorAll<HTMLElement>('.sp-eq-bar')) {
      const b = boxOf(barEl)!
      const grad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h)
      grad.addColorStop(0, accent.primary)
      grad.addColorStop(1, accent.secondary)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.roundRect(b.x, b.y, b.w, b.h, 4)
      ctx.fill()
    }
  }

  // Scrub timestamps + range slider
  const scrubTimes = root.querySelectorAll<HTMLElement>('.sp-scrub-times span')
  scrubTimes.forEach((span, index) => {
    const b = boxOf(span)!
    ctx.fillStyle = '#a1a1aa'
    ctx.font = '400 10px "Geist Mono", ui-monospace, monospace'
    ctx.textBaseline = 'top'
    ctx.textAlign = index === 1
      ? 'right'
      : 'left'
    ctx.fillText(span.textContent?.trim() ?? '', index === 1
      ? b.x + b.w
      : b.x, b.y)
    ctx.textAlign = 'left'
  })

  const scrubEl = root.querySelector<HTMLInputElement>('.sp-scrub')
  const scrub = boxOf(scrubEl)
  if (scrub && scrubEl) {
    const min = Number(scrubEl.min) || 0
    const max = Number(scrubEl.max) || 100
    const pct = Math.max(0, Math.min(1, (Number(scrubEl.value) - min) / Math.max(1, max - min)))
    const cy = scrub.y + scrub.h / 2
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.beginPath()
    ctx.roundRect(scrub.x, cy - 2.5, scrub.w, 5, 3)
    ctx.fill()
    ctx.fillStyle = accent.primary
    ctx.beginPath()
    ctx.roundRect(scrub.x, cy - 2.5, Math.max(5, scrub.w * pct), 5, 3)
    ctx.fill()
    const thumbX = scrub.x + 6 + (scrub.w - 12) * pct
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(thumbX, cy, isHover(scrubEl)
      ? 7
      : 5.5, 0, Math.PI * 2)
    ctx.fill()
  }

  // Transport buttons
  for (const btn of root.querySelectorAll<HTMLElement>('.sp-icon-btn')) {
    const b = boxOf(btn)!
    const primary = btn.classList.contains('primary')
    const hov = isHover(btn)
    ctx.fillStyle = primary
      ? accent.primary
      : hov
        ? 'rgba(255, 255, 255, 0.2)'
        : 'rgba(255, 255, 255, 0.09)'
    ctx.beginPath()
    ctx.roundRect(b.x, b.y, b.w, b.h, b.r)
    ctx.fill()
    if (!primary) {
      ctx.strokeStyle = hov ? accent.line : 'rgba(255, 255, 255, 0.16)'
      ctx.stroke()
    }
    ctx.fillStyle = primary ? '#05070c' : '#ffffff'
    ctx.font = '600 12px "Geist Mono", ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(btn.textContent?.trim() ?? '', b.x + b.w / 2, b.y + b.h / 2)
    ctx.textAlign = 'left'
  }

  // Tasks header + done pill
  const labelEl = root.querySelector<HTMLElement>('.sp-card-label')
  const label = boxOf(labelEl)
  if (label && labelEl) {
    ctx.fillStyle = '#d4d4d8'
    ctx.font = '600 11px "Geist Mono", ui-monospace, monospace'
    ctx.textBaseline = 'middle'
    ctx.fillText((labelEl.textContent?.trim() ?? '').toUpperCase(), label.x, label.y + label.h / 2)
  }

  const doneEl = root.querySelector<HTMLElement>('.sp-done-pill')
  const done = boxOf(doneEl)
  if (done && doneEl) {
    ctx.fillStyle = accent.soft
    ctx.beginPath()
    ctx.roundRect(done.x, done.y, done.w, done.h, done.r)
    ctx.fill()
    ctx.strokeStyle = accent.line
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.font = '500 11px "Geist Mono", ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(doneEl.textContent?.trim() ?? '', done.x + done.w / 2, done.y + done.h / 2)
    ctx.textAlign = 'left'
  }

  // Task items (real checkboxes)
  for (const row of root.querySelectorAll<HTMLElement>('.sp-task-item')) {
    const b = boxOf(row)!
    const hov = isHover(row)
    const checked = row.classList.contains('done')
    ctx.fillStyle = hov ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.28)'
    ctx.beginPath()
    ctx.roundRect(b.x, b.y, b.w, b.h, b.r)
    ctx.fill()
    ctx.strokeStyle = hov ? accent.line : 'rgba(255, 255, 255, 0.08)'
    ctx.stroke()

    const cb = boxOf(row.querySelector<HTMLElement>('input'))
    if (cb) {
      ctx.fillStyle = checked ? accent.primary : 'rgba(255, 255, 255, 0.08)'
      ctx.beginPath()
      ctx.roundRect(cb.x, cb.y, cb.w, cb.h, 4)
      ctx.fill()
      if (!checked) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
        ctx.stroke()
      }
      else {
        ctx.strokeStyle = '#05070c'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(cb.x + 3, cb.y + cb.h * 0.55)
        ctx.lineTo(cb.x + cb.w * 0.44, cb.y + cb.h - 3.5)
        ctx.lineTo(cb.x + cb.w - 3, cb.y + 3.5)
        ctx.stroke()
        ctx.lineWidth = 1
      }
    }

    const span = row.querySelector<HTMLElement>('span')
    const sb = boxOf(span)
    if (sb && span) {
      const text = span.textContent?.trim() ?? ''
      ctx.fillStyle = checked ? '#71717a' : '#f4f4f5'
      ctx.font = '400 12.5px Geist, ui-sans-serif, system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, sb.x, sb.y + sb.h / 2)
      if (checked) {
        const width = ctx.measureText(text).width
        ctx.strokeStyle = '#71717a'
        ctx.beginPath()
        ctx.moveTo(sb.x, sb.y + sb.h / 2)
        ctx.lineTo(sb.x + width, sb.y + sb.h / 2)
        ctx.stroke()
      }
    }
  }

  // Task text input + add button
  const inputEl = root.querySelector<HTMLInputElement>('.sp-task-input')
  const inputBox = boxOf(inputEl)
  if (inputBox && inputEl) {
    const isFocused = focused === inputEl
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)'
    ctx.beginPath()
    ctx.roundRect(inputBox.x, inputBox.y, inputBox.w, inputBox.h, inputBox.r)
    ctx.fill()
    ctx.strokeStyle = isFocused ? accent.primary : 'rgba(255, 255, 255, 0.16)'
    ctx.lineWidth = isFocused ? 1.5 : 1
    ctx.stroke()
    ctx.lineWidth = 1

    const value = inputEl.value
    const display = value || inputEl.placeholder
    ctx.fillStyle = value ? '#ffffff' : '#71717a'
    ctx.font = '400 12px Geist, ui-sans-serif, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.save()
    ctx.beginPath()
    ctx.rect(inputBox.x + 8, inputBox.y, inputBox.w - 16, inputBox.h)
    ctx.clip()
    ctx.fillText(display, inputBox.x + 10, inputBox.y + inputBox.h / 2)
    if (isFocused && Math.floor(now / 520) % 2 === 0) {
      const caretX = inputBox.x + 10 + (value
        ? ctx.measureText(value).width + 1
        : 0)
      ctx.fillStyle = accent.primary
      ctx.fillRect(caretX, inputBox.y + 8, 1.5, inputBox.h - 16)
    }
    ctx.restore()
  }

  const addEl = root.querySelector<HTMLElement>('.sp-task-add')
  const addBox = boxOf(addEl)
  if (addBox && addEl) {
    ctx.fillStyle = isHover(addEl)
      ? accent.primary
      : '#ffffff'
    ctx.beginPath()
    ctx.roundRect(addBox.x, addBox.y, addBox.w, addBox.h, addBox.r)
    ctx.fill()
    ctx.fillStyle = '#09090b'
    ctx.font = '700 15px "Geist Mono", ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('+', addBox.x + addBox.w / 2, addBox.y + addBox.h / 2)
    ctx.textAlign = 'left'
  }

  // Quick toggle switches
  for (const toggle of root.querySelectorAll<HTMLElement>('.sp-toggle')) {
    const b = boxOf(toggle)!
    const pressed = toggle.getAttribute('aria-pressed') === 'true'
    const hov = isHover(toggle)
    ctx.fillStyle = pressed
      ? accent.soft
      : hov
        ? 'rgba(255, 255, 255, 0.09)'
        : 'rgba(255, 255, 255, 0.045)'
    ctx.beginPath()
    ctx.roundRect(b.x, b.y, b.w, b.h, b.r)
    ctx.fill()
    ctx.strokeStyle = pressed ? accent.line : 'rgba(255, 255, 255, 0.12)'
    ctx.stroke()

    ctx.fillStyle = pressed ? '#ffffff' : '#d4d4d8'
    ctx.font = '500 11.5px Geist, ui-sans-serif, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(toggle.textContent?.trim() ?? '', b.x + 11, b.y + b.h / 2)

    const dot = boxOf(toggle.querySelector<HTMLElement>('.sp-toggle-dot'))
    if (dot) {
      ctx.fillStyle = pressed ? accent.primary : 'rgba(255, 255, 255, 0.25)'
      ctx.beginPath()
      ctx.arc(dot.x + dot.w / 2, dot.y + dot.h / 2, dot.w / 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 3. Floating top-right status pill (overhanging at high depth)
  const floatPillEl = root.querySelector<HTMLElement>('.sp-float-pill')
  const floatPill = boxOf(floatPillEl)
  if (floatPill && floatPillEl) {
    const grad = ctx.createLinearGradient(floatPill.x, floatPill.y, floatPill.x + floatPill.w, floatPill.y + floatPill.h)
    grad.addColorStop(0, 'rgba(14, 19, 30, 0.96)')
    grad.addColorStop(1, 'rgba(26, 33, 54, 0.96)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(floatPill.x, floatPill.y, floatPill.w, floatPill.h, floatPill.r)
    ctx.fill()
    ctx.strokeStyle = isHover(floatPillEl)
      ? '#ffffff'
      : accent.line
    ctx.stroke()

    ctx.fillStyle = accent.primary
    ctx.beginPath()
    ctx.arc(floatPill.x + 14, floatPill.y + floatPill.h / 2, 3.5, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = '#ffffff'
    ctx.font = '600 11px "Geist Mono", ui-monospace, monospace'
    ctx.textBaseline = 'middle'
    ctx.fillText(floatPillEl.textContent?.trim() ?? '', floatPill.x + 24, floatPill.y + floatPill.h / 2)
  }

  // 4. Floating bottom-right reaction dock (overhanging at highest depth)
  const dockEl = root.querySelector<HTMLElement>('.sp-float-dock')
  const dock = boxOf(dockEl)
  if (dock && dockEl) {
    ctx.fillStyle = 'rgba(15, 18, 28, 0.96)'
    ctx.beginPath()
    ctx.roundRect(dock.x, dock.y, dock.w, dock.h, dock.r)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.stroke()

    for (const react of dockEl.querySelectorAll<HTMLElement>('.sp-react')) {
      const b = boxOf(react)!
      const hov = isHover(react)
      ctx.fillStyle = hov ? accent.soft : 'rgba(255, 255, 255, 0.09)'
      ctx.beginPath()
      ctx.roundRect(b.x, b.y, b.w, b.h, b.r)
      ctx.fill()
      ctx.strokeStyle = hov ? accent.line : 'rgba(255, 255, 255, 0.14)'
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.font = '600 12px "Geist Mono", ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(react.textContent?.trim() ?? '', b.x + b.w / 2, b.y + b.h / 2)
      ctx.textAlign = 'left'
    }
  }

  ctx.restore()
}

export function mountDomLab(container: HTMLElement): LabController {
  container.innerHTML = /* html */ `
    <div class="lab-grid">
      <div class="panel">
        <div class="panel-head">
          <span>Interactive HTML-in-Canvas · click, type, drag directly on the canvas</span>
          <span class="status-pill"><span class="dot" data-dot></span><span data-status>initializing…</span></span>
        </div>
        <div class="stage ambient" data-stage>
          <canvas data-canvas content="drawable" layoutsubtree>
            <div drawable class="sp-scene" data-scene>
              <div class="sp-window" data-depth="0.18">
                <div class="sp-topbar" data-depth="0.28">
                  <div class="sp-lights">
                    <button type="button" class="sp-light red" data-light="reset" title="Reset counters"></button>
                    <button type="button" class="sp-light amber" data-light="pause" title="Pause player"></button>
                    <button type="button" class="sp-light green" data-light="play" title="Play"></button>
                  </div>
                  <span class="sp-win-title" data-depth="0.44">Spatial Studio</span>
                  <div class="sp-swatches" data-depth="0.62">
                    ${ACCENTS.map((a, idx) => `<button type="button" class="sp-swatch${idx === 0
                      ? ' active'
                      : ''}" data-accent="${a.id}" style="background:${a.primary}" aria-label="${a.id} theme"></button>`).join('')}
                  </div>
                </div>

                <div class="sp-body">
                  <div class="sp-card" data-depth="0.38">
                    <div class="sp-player-head">
                      <div class="sp-art" data-depth="0.68" data-art>${TRACKS[0]!.glyph}</div>
                      <div class="sp-track-meta">
                        <div class="sp-track-title" data-depth="0.58" data-track-title>${TRACKS[0]!.title}</div>
                        <div class="sp-track-artist" data-depth="0.48" data-track-artist>${TRACKS[0]!.artist}</div>
                      </div>
                    </div>

                    <div class="sp-eq" data-depth="0.52">
                      ${Array.from({ length: 10 }, (_, i) => `<div class="sp-eq-bar" style="height:${32 + ((i * 19) % 58)}%"></div>`).join('')}
                    </div>

                    <div class="sp-scrub-row" data-depth="0.64">
                      <div class="sp-scrub-times">
                        <span data-time-cur>00:42</span>
                        <span data-time-end>${formatTime(TRACKS[0]!.duration)}</span>
                      </div>
                      <input type="range" class="sp-scrub" min="0" max="${TRACKS[0]!.duration}" value="42" data-scrub aria-label="Track progress" />
                    </div>

                    <div class="sp-transport" data-depth="0.78">
                      <button type="button" class="sp-icon-btn" data-prev aria-label="Previous track">◀</button>
                      <button type="button" class="sp-icon-btn primary" data-play-toggle>Pause</button>
                      <button type="button" class="sp-icon-btn" data-next aria-label="Next track">▶</button>
                    </div>
                  </div>

                  <div class="sp-right">
                    <div class="sp-card" data-depth="0.44" style="flex:1">
                      <div class="sp-tasks-head">
                        <span class="sp-card-label" data-depth="0.56">Tasks</span>
                        <span class="sp-done-pill" data-depth="0.74" data-done-pill>2 / 3 done</span>
                      </div>
                      <div class="sp-task-list" data-task-list></div>
                      <form class="sp-task-form" data-task-form>
                        <input type="text" class="sp-task-input" placeholder="Type a task &amp; press Enter…" data-depth="0.72" data-task-input />
                        <button type="submit" class="sp-task-add" data-depth="0.78">+</button>
                      </form>
                    </div>

                    <div class="sp-toggles" data-depth="0.60">
                      <button type="button" class="sp-toggle" aria-pressed="true" data-depth="0.70" data-toggle>
                        <span>Ambient</span><span class="sp-toggle-dot"></span>
                      </button>
                      <button type="button" class="sp-toggle" aria-pressed="true" data-depth="0.70" data-toggle>
                        <span>Hi-Res</span><span class="sp-toggle-dot"></span>
                      </button>
                      <button type="button" class="sp-toggle" aria-pressed="false" data-depth="0.70" data-toggle>
                        <span>Sync</span><span class="sp-toggle-dot"></span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <button type="button" class="sp-float-pill" data-depth="0.92" data-float-status>
                <span>PLAYING</span>
              </button>

              <div class="sp-float-dock" data-depth="0.96">
                <button type="button" class="sp-react" data-react="0">▲ 42</button>
                <button type="button" class="sp-react" data-react="1">★ 18</button>
                <button type="button" class="sp-react" data-react="2">✦ 7</button>
              </div>
            </div>
          </canvas>
          <div class="dom-overlay-mount" data-overlay></div>
          <div class="hud">
            <span class="hud-chip" data-hud-capture>capture: --</span>
            <span class="hud-chip" data-hud-depth>depth: --</span>
          </div>
        </div>
      </div>

      <div class="panel controls">
        <div class="control-group">
          <div class="control-label"><span>Depth source</span></div>
          <div class="btn-row">
            <button type="button" class="btn active" data-depth-mode="dom">DOM data-depth (exact)</button>
            <button type="button" class="btn" data-depth-mode="model">AI Auto Depth</button>
          </div>
        </div>

        <div class="control-group">
          <div class="control-label"><span>View</span></div>
          <div class="btn-row">
            <button type="button" class="btn active" data-view="image">DOM</button>
            <button type="button" class="btn" data-view="depth">Depth map</button>
          </div>
        </div>

        <div class="control-group">
          <div class="control-label"><span>Backdrop (alpha test)</span></div>
          <div class="btn-row">
            <button type="button" class="btn active" data-bg="ambient">Ambient</button>
            <button type="button" class="btn" data-bg="checker">Checker</button>
            <button type="button" class="btn" data-bg="solid">Solid</button>
          </div>
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Strength</span>
            <span class="control-value" data-val-strength>0.045</span>
          </div>
          <input type="range" min="0" max="0.12" step="0.005" value="0.045" data-strength />
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Focus depth</span>
            <span class="control-value" data-val-focus>0.50</span>
          </div>
          <input type="range" min="0" max="1" step="0.02" value="0.5" data-focus />
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Focus blur</span>
            <span class="control-value" data-val-blur>0.20</span>
          </div>
          <input type="range" min="0" max="1" step="0.05" value="0.2" data-blur />
        </div>

        <label class="checkbox-row">
          <span>Idle sway</span>
          <input type="checkbox" checked data-sway />
        </label>

        <label class="checkbox-row">
          <span>Peek interactive DOM overlay</span>
          <input type="checkbox" data-peek />
        </label>

        <p class="note">
          Click buttons, switch accent colors, toggle checkboxes, drag the audio scrubber, or type a new task
          directly on the canvas. Uses <code>drawElementImageToTexture</code> + <code>updateElementGeometry</code>
          when HTML-in-Canvas is enabled, or an aligned transparent DOM hit-layer fallback otherwise.
        </p>
      </div>
    </div>
  `

  const stage = container.querySelector<HTMLElement>('[data-stage]')!
  const canvas = container.querySelector<DrawableCanvas>('[data-canvas]')!
  const overlay = container.querySelector<HTMLElement>('[data-overlay]')!
  const sceneEl = container.querySelector<HTMLElement>('[data-scene]')!
  const artEl = container.querySelector<HTMLElement>('[data-art]')!
  const trackTitleEl = container.querySelector<HTMLElement>('[data-track-title]')!
  const trackArtistEl = container.querySelector<HTMLElement>('[data-track-artist]')!
  const scrubEl = container.querySelector<HTMLInputElement>('[data-scrub]')!
  const timeCurEl = container.querySelector<HTMLElement>('[data-time-cur]')!
  const timeEndEl = container.querySelector<HTMLElement>('[data-time-end]')!
  const playToggleBtn = container.querySelector<HTMLButtonElement>('[data-play-toggle]')!
  const floatStatusBtn = container.querySelector<HTMLButtonElement>('[data-float-status]')!
  const taskListEl = container.querySelector<HTMLElement>('[data-task-list]')!
  const donePillEl = container.querySelector<HTMLElement>('[data-done-pill]')!
  const taskForm = container.querySelector<HTMLFormElement>('[data-task-form]')!
  const taskInput = container.querySelector<HTMLInputElement>('[data-task-input]')!
  const eqBars = [
    ...sceneEl.querySelectorAll<HTMLElement>('.sp-eq-bar'),
  ]

  const statusEl = container.querySelector<HTMLElement>('[data-status]')!
  const dotEl = container.querySelector<HTMLElement>('[data-dot]')!
  const hudCapture = container.querySelector<HTMLElement>('[data-hud-capture]')!
  const hudDepth = container.querySelector<HTMLElement>('[data-hud-depth]')!
  const strengthInput = container.querySelector<HTMLInputElement>('[data-strength]')!
  const focusInput = container.querySelector<HTMLInputElement>('[data-focus]')!
  const blurInput = container.querySelector<HTMLInputElement>('[data-blur]')!
  const swayInput = container.querySelector<HTMLInputElement>('[data-sway]')!
  const peekInput = container.querySelector<HTMLInputElement>('[data-peek]')!

  const colourBufferCanvas = document.createElement('canvas')
  const colourCtx = colourBufferCanvas.getContext('2d')!
  const depthBufferCanvas = document.createElement('canvas')
  const depthCtx = depthBufferCanvas.getContext('2d')!

  let active = false
  let disposed = false
  let initialized = false
  let captureMode: CaptureMode = 'fallback'
  let depthMode: DepthMode = 'dom'
  let depthView = false
  let strength = Number(strengthInput.value)
  let focusDepth = Number(focusInput.value)
  let focusBlur = Number(blurInput.value)

  let accent: AccentTheme = ACCENTS[0]!
  let trackIndex = 0
  let playing = true
  let trackPos = 42
  const reactions = [
    { symbol: '▲', count: 42 },
    { symbol: '★', count: 18 },
    { symbol: '✦', count: 7 },
  ]
  const tasks = [
    { text: 'Zero-readback video frames', done: true },
    { text: 'Alpha-preserving parallax', done: true },
    { text: 'Click, drag & type on canvas', done: false },
  ]

  let hoveredEl: HTMLElement | null = null
  let focusedEl: HTMLElement | null = null
  let colourDirty = true
  let depthDirty = true
  let drawDirty = true
  let lastAnimTime = performance.now()

  let gpu: Gpu | undefined
  let session: ModelSession | undefined
  let viewport: ParallaxViewport | undefined
  let renderer: ParallaxRenderer | undefined
  let depth: DepthProcessor | undefined
  let motion: ParallaxMotion | undefined
  let raf: number | undefined

  function setStatus(text: string, state: 'idle' | 'ok' | 'warn' = 'idle'): void {
    statusEl.textContent = text
    dotEl.className = state === 'idle'
      ? 'dot'
      : `dot ${state}`
  }

  function applyAccent(next: AccentTheme): void {
    accent = next
    sceneEl.style.setProperty('--sp-accent', next.primary)
    sceneEl.style.setProperty('--sp-accent-2', next.secondary)
    sceneEl.style.setProperty('--sp-accent-soft', next.soft)
    sceneEl.style.setProperty('--sp-accent-line', next.line)
    for (const btn of sceneEl.querySelectorAll<HTMLElement>('.sp-swatch'))
      btn.classList.toggle('active', btn.dataset.accent === next.id)
    markSceneChanged(false)
  }

  function syncPlayerDom(): void {
    const track = TRACKS[trackIndex]!
    artEl.textContent = track.glyph
    trackTitleEl.textContent = track.title
    trackArtistEl.textContent = track.artist
    scrubEl.max = String(track.duration)
    scrubEl.value = String(Math.floor(trackPos))
    timeCurEl.textContent = formatTime(trackPos)
    timeEndEl.textContent = formatTime(track.duration)
    playToggleBtn.textContent = playing ? 'Pause' : 'Play'
    floatStatusBtn.innerHTML = `<span>${playing ? 'PLAYING' : 'PAUSED'}</span>`
  }

  function renderTasksDom(): void {
    const visible = tasks.slice(-3)
    const offset = tasks.length - visible.length
    taskListEl.innerHTML = visible.map((task, idx) => {
      const i = offset + idx
      return /* html */ `
        <label class="sp-task-item${task.done ? ' done' : ''}" data-depth="0.60" data-task-idx="${i}">
          <input type="checkbox"${task.done ? ' checked' : ''} data-task-check="${i}" />
          <span>${escapeHtml(task.text)}</span>
        </label>
      `
    }).join('')
    const doneCount = tasks.filter(t => t.done).length
    donePillEl.textContent = `${doneCount} / ${tasks.length} done`
    markSceneChanged(true)
  }

  function syncReactionsDom(): void {
    for (const btn of sceneEl.querySelectorAll<HTMLButtonElement>('[data-react]')) {
      const idx = Number(btn.dataset.react)
      const item = reactions[idx]
      if (item)
        btn.textContent = `${item.symbol} ${item.count}`
    }
  }

  function syncInteractiveGeometry(): void {
    if (captureMode !== 'fallback') {
      canvas.updateElementGeometry?.(sceneEl, {
        canvasTransform: new DOMMatrix(),
      })
    }
  }

  function setupGpuObjects(nextGpu: Gpu): void {
    if (gpu === nextGpu && viewport && renderer && depth)
      return
    renderer?.dispose()
    depth?.dispose()
    viewport?.dispose()
    gpu = nextGpu
    viewport = createParallaxViewport(nextGpu, canvas, {
      host: stage,
      dpr: [1, 2],
      alphaMode: 'premultiplied',
      onResize: () => {
        syncInteractiveGeometry()
        markSceneChanged(true)
      },
    })
    renderer = createParallaxRenderer(nextGpu, 'labs-dom')
    depth = createDepthProcessor(nextGpu, 'labs-dom-depth')
    captureMode = detectCaptureMode(nextGpu, canvas)

    // In fallback mode, mount the real interactive DOM scene aligned directly over the canvas
    // so clicks, hovers, sliders, checkboxes, and keyboard typing work on the canvas seamlessly.
    if (captureMode === 'fallback' && sceneEl.parentElement !== overlay)
      overlay.append(sceneEl)

    syncInteractiveGeometry()
    hudCapture.textContent = `capture: ${captureMode}`
    setStatus(
      MODE_LABEL[captureMode],
      captureMode === 'fallback'
        ? 'warn'
        : 'ok',
    )
  }

  function captureDomColour(now: number): void {
    if (!gpu || !renderer)
      return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    let w = Math.max(1, Math.round((stage.clientWidth || SCENE_W) * dpr))
    let h = Math.max(1, Math.round((stage.clientHeight || SCENE_H) * dpr))
    const queue = gpu.device.queue.gpu as DrawableQueue

    if (captureMode === 'webgpu-draw' && queue.drawElementImageToTexture) {
      try {
        const def = canvas.getElementImageDefaultSize?.(sceneEl)
        if (def && Number.isFinite(def.width) && Number.isFinite(def.height) && def.width > 0 && def.height > 0) {
          w = Math.ceil(def.width)
          h = Math.ceil(def.height)
        }
      }
      catch {}
      try {
        const tex = renderer.ensureColourTexture([w, h])
        queue.drawElementImageToTexture(
          { source: sceneEl },
          {
            texture: tex.gpu,
            size: { width: w, height: h },
            premultipliedAlpha: false,
          },
        )
        syncInteractiveGeometry()
        colourDirty = false
      }
      catch {
        // Wait for the browser's next `paint` event if the element has no paint record yet.
        canvas.requestPaint?.()
      }
      return
    }
    if (captureMode === 'webgpu-copy' && queue.copyElementImageToTexture) {
      try {
        const tex = renderer.ensureColourTexture([w, h])
        try {
          queue.copyElementImageToTexture(sceneEl, { texture: tex.gpu, premultipliedAlpha: false })
        }
        catch {
          queue.copyElementImageToTexture(sceneEl, w, h, { texture: tex.gpu })
        }
        syncInteractiveGeometry()
        colourDirty = false
      }
      catch {
        canvas.requestPaint?.()
      }
      return
    }
    rasterizeFallbackDom(sceneEl, colourBufferCanvas, colourCtx, dpr, {
      accent,
      hovered: hoveredEl,
      focused: focusedEl,
      now,
    })
    renderer.setColour(colourBufferCanvas)
    colourDirty = false
  }

  async function updateDepth(now: number): Promise<void> {
    if (!gpu || !renderer || !depth)
      return
    depthDirty = false
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const start = performance.now()
    if (depthMode === 'dom') {
      rasterizeDomDepth(sceneEl, depthBufferCanvas, depthCtx, dpr)
      depth.fromImage(depthBufferCanvas, undefined, { refine: false })
      hudDepth.textContent = `depth: DOM exact (${(performance.now() - start).toFixed(1)} ms)`
      requestDraw()
      return
    }

    setStatus('loading depth-anything…', 'warn')
    const modelSession = session ?? await getModelSession('depth-anything')
    if (disposed)
      return
    session = modelSession
    if (gpu !== modelSession.gpu)
      setupGpuObjects(modelSession.gpu)
    captureDomColour(now)
    if (captureMode === 'webgpu-draw' || captureMode === 'webgpu-copy') {
      rasterizeFallbackDom(sceneEl, colourBufferCanvas, colourCtx, dpr, {
        accent,
        hovered: hoveredEl,
        focused: focusedEl,
        now,
      })
    }
    const t0 = performance.now()
    await modelSession.estimateDepth(colourBufferCanvas, { resolution: 518 }, (buf, size) => {
      if (!disposed && depth && renderer)
        depth.fromModelBuffer(buf, modelSession.model, size, renderer.colour, { refine: true })
    })
    hudDepth.textContent = `depth: AI model (${(performance.now() - t0).toFixed(0)} ms)`
    setStatus(
      MODE_LABEL[captureMode],
      captureMode === 'fallback'
        ? 'warn'
        : 'ok',
    )
    requestDraw()
  }

  function markSceneChanged(layoutChanged: boolean): void {
    colourDirty = true
    if (layoutChanged)
      depthDirty = true
    canvas.requestPaint?.()
    requestDraw()
  }

  function requestDraw(): void {
    drawDirty = true
    if (raf === undefined && active && !disposed)
      raf = requestAnimationFrame(tick)
  }

  function animateEqualizer(now: number, dt: number): boolean {
    if (!playing)
      return false
    const track = TRACKS[trackIndex]!
    trackPos = (trackPos + dt) % track.duration
    scrubEl.value = String(Math.floor(trackPos))
    timeCurEl.textContent = formatTime(trackPos)
    const t = now / 1000
    eqBars.forEach((bar, i) => {
      const wave = 0.5 + 0.5 * Math.sin(t * (3.2 + i * 0.55) + i * 1.1) * Math.cos(t * 1.7 + i * 0.4)
      const pct = Math.round(18 + wave * 78)
      bar.style.height = `${pct}%`
    })
    colourDirty = true
    return true
  }

  function tick(now: number): void {
    raf = undefined
    if (!active || disposed)
      return
    const animDt = Math.min(0.1, (now - lastAnimTime) / 1000)
    lastAnimTime = now

    if (viewport && renderer && depth && motion) {
      const eqRunning = animateEqualizer(now, animDt)
      const caretBlinking = focusedEl === taskInput
      if (caretBlinking)
        colourDirty = true

      if (colourDirty)
        captureDomColour(now)
      if (depthDirty)
        void updateDepth(now)

      const frame = motion.step(now)
      const needDraw = frame.active || drawDirty || eqRunning || caretBlinking
      if (needDraw && depth.hasDepth) {
        drawDirty = false
        renderer.draw(viewport.surface, depth, {
          pointer: frame.pointer,
          strength,
          focus: focusDepth,
          depthView,
          blur: focusBlur * frame.blur,
          focusPoint: frame.focusPoint,
          follow: frame.follow,
          dt: frame.dt,
          fit: viewport.fitTransform([stage.clientWidth || SCENE_W, stage.clientHeight || SCENE_H]),
        })
      }

      if (frame.active || eqRunning || caretBlinking)
        raf = requestAnimationFrame(tick)
    }
  }

  // ---- native HTML-in-Canvas paint event ----
  canvas.addEventListener('paint', () => {
    captureDomColour(performance.now())
    if (depthMode === 'dom' && depthDirty)
      void updateDepth(performance.now())
    requestDraw()
  })

  // ---- interactive DOM event handlers ----

  sceneEl.addEventListener('pointerover', (event) => {
    hoveredEl = event.target instanceof HTMLElement
      ? event.target
      : null
    markSceneChanged(false)
  })
  sceneEl.addEventListener('pointerout', () => {
    hoveredEl = null
    markSceneChanged(false)
  })
  sceneEl.addEventListener('focusin', (event) => {
    focusedEl = event.target instanceof HTMLElement
      ? event.target
      : null
    markSceneChanged(false)
  })
  sceneEl.addEventListener('focusout', () => {
    focusedEl = null
    markSceneChanged(false)
  })

  // Theme accent swatches
  for (const swatch of sceneEl.querySelectorAll<HTMLButtonElement>('[data-accent]')) {
    swatch.addEventListener('click', () => {
      const next = ACCENTS.find(a => a.id === swatch.dataset.accent)
      if (next)
        applyAccent(next)
    })
  }

  // Window traffic lights
  for (const light of sceneEl.querySelectorAll<HTMLButtonElement>('[data-light]')) {
    light.addEventListener('click', () => {
      const action = light.dataset.light
      if (action === 'pause') {
        playing = false
      }
      else if (action === 'play') {
        playing = true
      }
      else if (action === 'reset') {
        reactions[0]!.count = 42
        reactions[1]!.count = 18
        reactions[2]!.count = 7
        syncReactionsDom()
      }
      syncPlayerDom()
      markSceneChanged(false)
    })
  }

  // Player controls
  function togglePlay(): void {
    playing = !playing
    syncPlayerDom()
    markSceneChanged(false)
  }

  playToggleBtn.addEventListener('click', togglePlay)
  floatStatusBtn.addEventListener('click', togglePlay)

  sceneEl.querySelector('[data-prev]')!.addEventListener('click', () => {
    trackIndex = (trackIndex - 1 + TRACKS.length) % TRACKS.length
    trackPos = 0
    syncPlayerDom()
    markSceneChanged(false)
  })

  sceneEl.querySelector('[data-next]')!.addEventListener('click', () => {
    trackIndex = (trackIndex + 1) % TRACKS.length
    trackPos = 0
    syncPlayerDom()
    markSceneChanged(false)
  })

  scrubEl.addEventListener('input', () => {
    trackPos = Number(scrubEl.value)
    timeCurEl.textContent = formatTime(trackPos)
    markSceneChanged(false)
  })

  // Checklist checkboxes + add task form
  taskListEl.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement
    if (!target.dataset.taskCheck)
      return
    const idx = Number(target.dataset.taskCheck)
    const item = tasks[idx]
    if (item) {
      item.done = target.checked
      renderTasksDom()
    }
  })

  taskInput.addEventListener('input', () => {
    markSceneChanged(false)
  })

  taskForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const text = taskInput.value.trim()
    if (!text)
      return
    tasks.push({ text, done: false })
    taskInput.value = ''
    renderTasksDom()
  })

  // Quick toggle switches
  for (const toggle of sceneEl.querySelectorAll<HTMLButtonElement>('[data-toggle]')) {
    toggle.addEventListener('click', () => {
      const next = toggle.getAttribute('aria-pressed') !== 'true'
      toggle.setAttribute('aria-pressed', String(next))
      markSceneChanged(false)
    })
  }

  // Floating reaction counters
  for (const btn of sceneEl.querySelectorAll<HTMLButtonElement>('[data-react]')) {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.react)
      const item = reactions[idx]
      if (item) {
        item.count += 1
        syncReactionsDom()
        markSceneChanged(true)
      }
    })
  }

  // ---- side panel controls ----

  const depthButtons = [
    ...container.querySelectorAll<HTMLButtonElement>('[data-depth-mode]'),
  ]
  for (const btn of depthButtons) {
    btn.addEventListener('click', () => {
      depthMode = btn.dataset.depthMode as DepthMode
      for (const b of depthButtons)
        b.classList.toggle('active', b === btn)
      depthDirty = true
      void updateDepth(performance.now())
    })
  }

  const viewButtons = [
    ...container.querySelectorAll<HTMLButtonElement>('[data-view]'),
  ]
  for (const btn of viewButtons) {
    btn.addEventListener('click', () => {
      depthView = btn.dataset.view === 'depth'
      for (const b of viewButtons)
        b.classList.toggle('active', b === btn)
      requestDraw()
    })
  }

  const bgButtons = [
    ...container.querySelectorAll<HTMLButtonElement>('[data-bg]'),
  ]
  for (const btn of bgButtons) {
    btn.addEventListener('click', () => {
      const bg = btn.dataset.bg
      stage.classList.toggle('checker', bg === 'checker')
      stage.classList.toggle('ambient', bg === 'ambient')
      for (const b of bgButtons)
        b.classList.toggle('active', b === btn)
    })
  }

  strengthInput.addEventListener('input', () => {
    strength = Number(strengthInput.value)
    container.querySelector('[data-val-strength]')!.textContent = strength.toFixed(3)
    requestDraw()
  })
  focusInput.addEventListener('input', () => {
    focusDepth = Number(focusInput.value)
    container.querySelector('[data-val-focus]')!.textContent = focusDepth.toFixed(2)
    requestDraw()
  })
  blurInput.addEventListener('input', () => {
    focusBlur = Number(blurInput.value)
    container.querySelector('[data-val-blur]')!.textContent = focusBlur.toFixed(2)
    motion?.configure({ focusBlur })
    requestDraw()
  })
  swayInput.addEventListener('change', () => {
    motion?.configure({
      idle: swayInput.checked ? 'sway' : 'none',
    })
    requestDraw()
  })
  peekInput.addEventListener('change', () => {
    overlay.classList.toggle('peek', peekInput.checked)
  })

  renderTasksDom()
  syncPlayerDom()
  syncReactionsDom()

  async function init(): Promise<void> {
    if (initialized)
      return
    initialized = true
    if (!hasWebGpu()) {
      setStatus('WebGPU unavailable', 'warn')
      return
    }
    const renderGpu = await getRenderGpu()
    if (disposed)
      return
    setupGpuObjects(renderGpu)
    motion = createParallaxMotion({
      element: stage,
      trigger: 'hover',
      idle: swayInput.checked ? 'sway' : 'none',
      smoothing: 150,
      focusBlur,
      onChange: () => requestDraw(),
    })
    motion.connect()
    await document.fonts.ready.catch(() => {})
    syncInteractiveGeometry()
    markSceneChanged(true)
  }

  return {
    activate() {
      if (active || disposed)
        return
      active = true
      lastAnimTime = performance.now()
      motion?.setVisible(true)
      void init()
      requestDraw()
    },
    deactivate() {
      active = false
      motion?.setVisible(false)
      if (raf !== undefined)
        cancelAnimationFrame(raf)
      raf = undefined
      motion?.pauseClock()
    },
    dispose() {
      disposed = true
      this.deactivate()
      motion?.dispose()
      renderer?.dispose()
      depth?.dispose()
      viewport?.dispose()
    },
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
