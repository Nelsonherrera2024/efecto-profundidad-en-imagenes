import type { Gpu, Surface } from 'vgpu'
import type { CachedDepth } from './depth-cache'
import type { ObjectFit, ObjectPosition } from './fit'
import type { DepthModelOption } from './models'
import type { ParallaxPipeline } from './pipeline'
import type { ModelSession } from './runtime'
import type { DepthMapCache, ModelCache, StoredDepthMap } from './storage'
import type { ResolvedTrigger } from './trigger'
import type { ImgAutoParallaxEventMap, ParallaxDepthSource, ParallaxErrorDetail, ParallaxFocusBlurOn, ParallaxIdle, ParallaxLayer, ParallaxMultiplier, ParallaxOptions, ParallaxSource, ParallaxState, ParallaxStats, ParallaxTrigger, ParallaxTriggerTarget, ParallaxView } from './types'
import type { WebGLRenderer } from './webgl'
import { surface } from 'vgpu'
import { estimateDepth, forgetDepth, getDepth, hasDepth, isDisposed, readModelDepth } from './depth-cache'
import { CENTRED, fitTransform, parseObjectPosition } from './fit'
import { gyroAvailable, hasGyroReading, needsGyroPermission, prefersTouchInput, requestGyroPermission, subscribeGyro } from './gyro'
import { parseMultiplier, resolveMultiplier, stringifyMultiplier } from './multiplier'
import { subscribePagePointer } from './page-pointer'
import { createParallaxPipeline } from './pipeline'
import { readPrecompiled, readStored } from './preprocess'
import { configEvents, getDefaultModel, getDepthMapCache, getModelCache, getModelSession, getRenderGpu, hasWebGpu, warnWebGpuUnavailable } from './runtime'
import { prefersReducedMotion, scrollProgress, subscribeReducedMotion, subscribeScroll } from './scroll'
import { DEPTH_MAP_CACHES, MODEL_CACHES, readDepthMap, writeDepthMap } from './storage'
import { DEPRECATED_TRIGGERS, documentScrollProgress, parseTriggerTarget, resolveTrigger, triggerTokens } from './trigger'
import { clamp1, dimensionToCss, easeFactor, parseEnum, parseNumber } from './utils'

const IDLES: readonly ParallaxIdle[] = ['none', 'sway']

const VIEWS: readonly ParallaxView[] = ['image', 'depth']

const FOCUS_BLUR_ON: readonly ParallaxFocusBlurOn[] = ['always', 'hover']

const LAYERS: readonly ParallaxLayer[] = [
  'image',
  'foreground',
  'flat',
  'background',
]
const LAYER_INDEX: Record<ParallaxLayer, 0 | 1 | 2 | 3> = {
  image: 0,
  foreground: 1,
  flat: 2,
  background: 3,
}

const OBJECT_FITS: readonly ObjectFit[] = [
  'fill',
  'contain',
  'cover',
  'none',
  'scale-down',
]

/** Attributes forwarded verbatim to the inner `<img>`. */
const IMG_ATTRIBUTES = [
  'src',
  'srcset',
  'sizes',
  'alt',
  'width',
  'height',
  'loading',
  'decoding',
  'crossorigin',
  'referrerpolicy',
  'fetchpriority',
] as const

export const DEFAULTS = {
  strength: 0.03,
  focusDepth: 0.5,
  smoothing: 150,
  resolution: 518,
  trigger: 'auto' as ParallaxTrigger,
  idle: 'none' as ParallaxIdle,
  view: 'image' as ParallaxView,
  focusBlur: 0,
  focusBlurOn: 'always' as ParallaxFocusBlurOn,
  /** @deprecated Use `focusBlur`. */
  defocus: 0,
  layer: 'image' as ParallaxLayer,
  cutoff: 0.6,
}

const STYLE = /* css */ `
  :host {
    display: inline-block;
    position: relative;
    width: var(--_iap-width, auto);
    height: var(--_iap-height, auto);
  }
  :host([hidden]) { display: none; }
  img, canvas {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
  }
  /* object-fit / object-position on the element apply to the image, like on <img>. */
  img {
    object-fit: inherit;
    object-position: inherit;
    /* Near-instant transitions, so any change to the element's object-fit / object-position
       (class, inline style, media query, stylesheet) fires transitionrun to redraw with. */
    transition: object-fit 1ms allow-discrete, object-position 1ms allow-discrete;
  }
  canvas {
    position: absolute;
    inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--img-auto-parallax-fade, 0.3s) ease;
  }
  :host([data-state="ready"]) canvas { opacity: 1; }
  /* While live, a press or drag steers the effect: no callout, selection or image drag.
     Scrolling stays (no touch-action change), and a plain-image fallback keeps <img> behaviour. */
  :host([data-state="ready"]) {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  :host([data-state="ready"]) img { -webkit-user-drag: none; }
  /* A foreground layer has no plain-image fallback: without depth it shows nothing. */
  :host([layer="foreground"]) img { visibility: hidden; }
`

/** How long an element may stay out of view before its GPU resources are released. */
const RELEASE_DELAY = 1000

interface GpuView {
  readonly gpu: Gpu
  readonly output: Surface
  readonly pipeline: ParallaxPipeline
}

type RenderView = GpuView | { webgl: WebGLRenderer }

// Typed listeners for the element's own events (`parallax-ready`, `parallax-error`).
// eslint-disable-next-line ts/no-unsafe-declaration-merging
export interface ImgAutoParallaxElement {
  addEventListener: (<K extends keyof ImgAutoParallaxEventMap>(type: K, listener: (this: ImgAutoParallaxElement, event: ImgAutoParallaxEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions) => void) & ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => void)
  removeEventListener: (<K extends keyof ImgAutoParallaxEventMap>(type: K, listener: (this: ImgAutoParallaxElement, event: ImgAutoParallaxEventMap[K]) => unknown, options?: boolean | EventListenerOptions) => void) & ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => void)
}

/**
 * `<img-auto-parallax>`: an `<img>` that estimates depth on the GPU and
 * shifts its layers with the pointer or device tilt. Falls back to the plain
 * image when disabled, without a supported renderer, or when the image cannot be read.
 */
// eslint-disable-next-line ts/no-unsafe-declaration-merging
export class ImgAutoParallaxElement extends HTMLElement implements Required<ParallaxOptions> {
  static readonly observedAttributes = [
    ...IMG_ATTRIBUTES,
    'disabled',
    'model',
    'src-depth',
    'cache-model',
    'cache-depth-map',
    'strength',
    'focus-depth',
    'smoothing',
    'resolution',
    'trigger',
    'trigger-target',
    'trigger-hover-target',
    'trigger-scroll-target',
    'multiplier',
    'invert',
    'idle',
    'view',
    'focus-blur',
    'focus-blur-on',
    'defocus',
    'refocus',
    'layer',
    'cutoff',
  ]

  readonly #img: HTMLImageElement
  #canvas: HTMLCanvasElement
  #view: RenderView | undefined
  #starting: number | undefined
  #lifecycle = 0
  #estimateToken = 0
  /** Key (model + resolution + url) of the in-flight or finished estimate. */
  #estimatedKey: string | undefined
  /** Model that failed for this element, so it is not retried on every scroll. */
  #failedModel: string | undefined
  #hasDepth = false
  /** `refresh()` asked for a new estimate, not the shared result. */
  #forceFresh = false
  #visible = false
  #releaseTimer: ReturnType<typeof setTimeout> | undefined
  #resizeObserver: ResizeObserver | undefined
  #intersectionObserver: IntersectionObserver | undefined
  #unsubscribeGyro: (() => void) | undefined
  #unsubscribePage: (() => void) | undefined
  #unsubscribeScroll: (() => void) | undefined
  #scrollMode: 'explicit' | 'fallback' | undefined
  /** With a `document` or selector hover target: the pointer is inside that target. */
  #hoverInside = false
  /** Where the pointer is over this image (0..1), for depth-of-field focus; null when not over it. */
  #focusUv: [number, number] | null = null
  #fit: ObjectFit = 'fill'
  #position: ObjectPosition = CENTRED
  /** Layout size in CSS px. */
  #box: [number, number] = [0, 0]

  readonly #pointer: [number, number] = [0, 0]
  readonly #target: [number, number] = [0, 0]
  /** The last input before `multiplier`, so a new multiplier applies to it at once. */
  #input: { source: ParallaxSource, x: number, y: number } | undefined
  /** Seconds into the sway cycle this element starts at, so images on one page drift out of step. */
  readonly #swayPhase = Math.random() * 77
  /** Someone is actively steering (hovering, tilting, or `setPointer`). */
  #engaged = false
  #raf: number | undefined
  #lastTick: number | undefined
  #dirty = false
  /** 0..1: how much depth-of-field focus follows the pointer (eased). */
  #follow = 0
  /** 0..1: how much of `focusBlur` is applied (eased); `focusBlurOn="hover"` fades it out unless a pointer is over the image. */
  #blur = 1
  /** Keep drawing until this time so the GPU-side focus pull can settle. */
  #settleUntil = 0
  readonly #stats: ParallaxStats = { depthSource: null, depthTime: null, frames: 0 }

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = STYLE
    this.#img = document.createElement('img')
    this.#img.part.add('img')
    this.#canvas = document.createElement('canvas')
    this.#canvas.part.add('canvas')
    this.#canvas.setAttribute('aria-hidden', 'true')
    root.append(style, this.#img, this.#canvas)

    this.#img.addEventListener('load', () => {
      this.#readLayout()
      this.dispatchEvent(new Event('load'))
      if (this.#view && this.#active)
        void this.#estimate()
    })
    this.#img.addEventListener('error', () => {
      this.dispatchEvent(new Event('error'))
      // `#estimate` waits for the image to settle; now it has, report the failure.
      if (this.#view && this.#active)
        void this.#estimate()
    })
    this.#img.addEventListener('transitionrun', (event) => {
      if (event.propertyName === 'object-fit' || event.propertyName === 'object-position') {
        this.#readLayout()
        this.#requestRedraw()
      }
    })
    this.addEventListener('pointermove', this.#onPointerMove)
    this.addEventListener('pointerleave', this.#onPointerLeave)
    this.addEventListener('click', this.#onClick)
    this.addEventListener('pointerdown', this.#onPointerDown)
    this.addEventListener('dragstart', this.#onDragStart)
    this.addEventListener('contextmenu', this.#onContextMenu)
  }

  // ---- <img>-like API -------------------------------------------------------

  get src(): string { return this.#img.src }
  set src(value: string) { this.setAttribute('src', value) }
  get alt(): string { return this.getAttribute('alt') ?? '' }
  set alt(value: string) { this.setAttribute('alt', value) }
  get currentSrc(): string { return this.#img.currentSrc }
  get complete(): boolean { return this.#img.complete }
  get naturalWidth(): number { return this.#img.naturalWidth }
  get naturalHeight(): number { return this.#img.naturalHeight }
  decode(): Promise<void> { return this.#img.decode() }

  // ---- parallax options -----------------------------------------------------

  /** Plain image when true: no model, no GPU work. */
  get disabled(): boolean { return this.hasAttribute('disabled') }
  set disabled(value: boolean) { this.toggleAttribute('disabled', value) }

  /** Model for this element: `auto`, a preset (`q4f16`, `q4`, `fp16`, `fp32`) or a registered name. Defaults to `configure({ model })`. */
  /**
   * A precompiled depth map (grayscale, near = bright, any size), e.g. from
   * `img-auto-parallax-build precompute`. When set, no model or ONNX Runtime is loaded.
   */
  get srcDepth(): string | null { return this.getAttribute('src-depth') }
  set srcDepth(value: string | null | undefined) {
    if (value)
      this.setAttribute('src-depth', value)
    else
      this.removeAttribute('src-depth')
  }

  get model(): string | null { return this.getAttribute('model') }
  set model(value: string | null) {
    if (value === null)
      this.removeAttribute('model')
    else
      this.setAttribute('model', value)
  }

  /**
   * Where this element keeps the model it downloads across page loads: `cache-api`
   * (Cache API), `indexeddb` or `none`. Defaults to `configure({ cacheModel })`.
   */
  get cacheModel(): ModelCache | null { return parseCache(this.getAttribute('cache-model'), MODEL_CACHES) }
  set cacheModel(value: ModelCache | null) {
    if (value === null)
      this.removeAttribute('cache-model')
    else
      this.setAttribute('cache-model', value)
  }

  /**
   * Where this element keeps its estimated depth map across page loads, so a later
   * visit needs no model: `session` (sessionStorage), `indexeddb` or `none`.
   * Defaults to `configure({ cacheDepthMap })`. Ignored with `src-depth`.
   */
  get cacheDepthMap(): DepthMapCache | null { return parseCache(this.getAttribute('cache-depth-map'), DEPTH_MAP_CACHES) }
  set cacheDepthMap(value: DepthMapCache | null) {
    if (value === null)
      this.removeAttribute('cache-depth-map')
    else
      this.setAttribute('cache-depth-map', value)
  }

  /** Maximum displacement as a fraction of the image height (0–0.3, default 0.03). */
  get strength(): number { return parseNumber(this.getAttribute('strength'), DEFAULTS.strength, 0, 0.3) }
  set strength(value: number) { this.setAttribute('strength', String(value)) }

  /** Nearness of the plane that stays still: 0 = background, 1 = foreground (default 0.5). */
  get focusDepth(): number { return parseNumber(this.getAttribute('focus-depth'), DEFAULTS.focusDepth, 0, 1) }
  set focusDepth(value: number) { this.setAttribute('focus-depth', String(value)) }

  /** Easing time constant in ms; 0 follows the input immediately (default 150). */
  get smoothing(): number { return parseNumber(this.getAttribute('smoothing'), DEFAULTS.smoothing, 0, 5000) }
  set smoothing(value: number) { this.setAttribute('smoothing', String(value)) }

  /** Long side of the depth model input in px; higher is sharper and slower (default 518). */
  get resolution(): number { return parseNumber(this.getAttribute('resolution'), DEFAULTS.resolution, 56, 1540) }
  set resolution(value: number) { this.setAttribute('resolution', String(value)) }

  /** What drives the effect (default `auto`). */
  get trigger(): ParallaxTrigger {
    const tokens = triggerTokens(this.getAttribute('trigger'))
    return tokens.length
      ? tokens.join(' ')
      : DEFAULTS.trigger
  }

  set trigger(value: ParallaxTrigger) { this.setAttribute('trigger', value) }

  /**
   * What `hover` and `scroll` follow: `self` (default), `document`, or a CSS selector
   * such as `#hero`. `triggerHoverTarget` and `triggerScrollTarget` override it.
   */
  get triggerTarget(): ParallaxTriggerTarget | null { return parseTriggerTarget(this.getAttribute('trigger-target')) }
  set triggerTarget(value: ParallaxTriggerTarget | null | undefined) { this.#setOptional('trigger-target', value) }

  /** What `hover` follows, overriding `triggerTarget`: `self`, `document`, or a selector. */
  get triggerHoverTarget(): ParallaxTriggerTarget | null { return parseTriggerTarget(this.getAttribute('trigger-hover-target')) }
  set triggerHoverTarget(value: ParallaxTriggerTarget | null | undefined) { this.#setOptional('trigger-hover-target', value) }

  /** What `scroll` follows, overriding `triggerTarget`: `self`, `document`, or a selector. */
  get triggerScrollTarget(): ParallaxTriggerTarget | null { return parseTriggerTarget(this.getAttribute('trigger-scroll-target')) }
  set triggerScrollTarget(value: ParallaxTriggerTarget | null | undefined) { this.#setOptional('trigger-scroll-target', value) }

  #setOptional(name: string, value: string | null | undefined): void {
    if (value)
      this.setAttribute(name, value)
    else
      this.removeAttribute(name)
  }

  /**
   * Scale the motion: a number for both axes, or `{ x, y }` plus overrides per input
   * source (`hover`, `gyro`, `scroll`, `sway`, `manual`); `0` keeps an axis still.
   * As an attribute: `multiplier="0.5"`, `multiplier="0 1"` (x y), or JSON.
   */
  get multiplier(): ParallaxMultiplier { return parseMultiplier(this.getAttribute('multiplier')) }
  set multiplier(value: ParallaxMultiplier | string) { this.setAttribute('multiplier', stringifyMultiplier(value)) }

  /**
   * Reverse the direction of motion.
   * @deprecated Use `multiplier="-1"` (or `multiplier="-1 1"` for one axis).
   */
  get invert(): boolean { return this.hasAttribute('invert') }
  set invert(value: boolean) { this.toggleAttribute('invert', value) }

  /** Motion while nobody interacts (default `none`). */
  get idle(): ParallaxIdle { return parseEnum(this.getAttribute('idle'), IDLES, DEFAULTS.idle) }
  set idle(value: ParallaxIdle) { this.setAttribute('idle', value) }

  /** `depth` shows the estimated depth map instead of the photo (default `image`). */
  get view(): ParallaxView { return parseEnum(this.getAttribute('view'), VIEWS, DEFAULTS.view) }
  set view(value: ParallaxView) { this.setAttribute('view', value) }

  /**
   * Depth of field: how strongly depths away from the focus blur (0–1, default 0 = off).
   * Focus follows whatever is under the pointer (or tilt, or the idle sway); at rest
   * it falls back to `focus-depth`.
   */
  get focusBlur(): number {
    // The deprecated `defocus` attribute still counts when `focus-blur` is not set.
    return parseNumber(this.getAttribute('focus-blur') ?? this.getAttribute('defocus'), DEFAULTS.focusBlur, 0, 1)
  }

  set focusBlur(value: number) {
    this.removeAttribute('defocus')
    this.setAttribute('focus-blur', String(value))
  }

  /**
   * When `focus-blur` shows: `always` (default), or `hover`: only while a pointer is
   * over the image, sharp otherwise (gyro, sway and `setPointer` keep it sharp).
   */
  get focusBlurOn(): ParallaxFocusBlurOn {
    const value = this.getAttribute('focus-blur-on')
    if (value === null && this.hasAttribute('refocus'))
      return 'hover'
    return parseEnum(value, FOCUS_BLUR_ON, DEFAULTS.focusBlurOn)
  }

  set focusBlurOn(value: ParallaxFocusBlurOn) {
    this.removeAttribute('refocus')
    this.setAttribute('focus-blur-on', value)
  }

  /** @deprecated Use `focusBlur` (`focus-blur`). */
  get defocus(): number { return this.focusBlur }
  set defocus(value: number) {
    warnFocusRename('defocus')
    this.focusBlur = value
  }

  /** @deprecated Use `focusBlurOn = 'hover'` (`focus-blur-on="hover"`). */
  get refocus(): boolean { return this.focusBlurOn === 'hover' }
  set refocus(value: boolean) {
    warnFocusRename('refocus')
    this.removeAttribute('refocus')
    if (value)
      this.setAttribute('focus-blur-on', 'hover')
    else
      this.removeAttribute('focus-blur-on')
  }

  /**
   * `foreground` draws only what is nearer than `cutoff`; `flat` draws the whole photo
   * moving in lockstep with it; `background` draws the rest, with the foreground filled
   * in, moving less, so the subject separates from it. Stack `flat` or `background`, your
   * content, then `foreground` to tuck content behind the subject, like a lock-screen depth effect.
   */
  get layer(): ParallaxLayer { return parseEnum(this.getAttribute('layer'), LAYERS, DEFAULTS.layer) }
  set layer(value: ParallaxLayer) { this.setAttribute('layer', value) }

  /** Nearness threshold between `layer="foreground"` and `layer="background"` (0–1, default 0.6). */
  get cutoff(): number { return parseNumber(this.getAttribute('cutoff'), DEFAULTS.cutoff, 0, 1) }
  set cutoff(value: number) { this.setAttribute('cutoff', String(value)) }

  /**
   * How the current depth map was made and how long it took, and how many frames
   * have been drawn. A snapshot: read it again for fresh numbers.
   */
  get stats(): ParallaxStats {
    return { ...this.#stats }
  }

  /** Current lifecycle state; also reflected as the `data-state` attribute. */
  get state(): ParallaxState {
    return (this.dataset.state as ParallaxState | undefined) ?? 'static'
  }

  /**
   * Steer the effect yourself, with `x`/`y` in -1..1. Pass `null` to release
   * control. Works with any trigger; use `trigger="manual"` to ignore others.
   */
  setPointer(x: number | null, y = 0): void {
    if (x === null)
      this.#release()
    else
      this.#steer(x, y, 'manual')
  }

  /** Re-run depth estimation for the current image, bypassing the shared cache. */
  refresh(): void {
    this.#forceFresh = true
    this.#restart()
  }

  /** Start over with the current options (a new model or depth map). */
  #restart(): void {
    this.#lifecycle += 1
    this.#estimateToken += 1
    this.#estimatedKey = undefined
    this.#failedModel = undefined
    if (this.state === 'error' || this.state === 'unsupported')
      delete this.dataset.state
    this.#sync()
    if (this.#view && this.#active)
      void this.#estimate()
  }

  // ---- lifecycle -------------------------------------------------------------

  connectedCallback(): void {
    this.#lifecycle += 1
    this.#resizeObserver = new ResizeObserver(() => this.#measure())
    this.#resizeObserver.observe(this)
    this.#intersectionObserver = new IntersectionObserver((entries) => {
      this.#visible = entries.some(entry => entry.isIntersecting)
      clearTimeout(this.#releaseTimer)
      if (this.#visible) {
        this.#sync()
        // Pick up the scroll position at once rather than on the next scroll.
        if (this.#scrollMode === 'explicit')
          this.#onScroll()
      }
      else {
        this.#releaseTimer = setTimeout(() => this.#hibernate(), RELEASE_DELAY)
      }
    }, { rootMargin: '200px' })
    this.#intersectionObserver.observe(this)
    configEvents.addEventListener('change', this.#onConfigChange)
    this.#updateInputs()
    this.#sync()
  }

  disconnectedCallback(): void {
    this.#lifecycle += 1
    this.#estimateToken += 1
    this.#estimatedKey = undefined
    this.#resizeObserver?.disconnect()
    this.#intersectionObserver?.disconnect()
    configEvents.removeEventListener('change', this.#onConfigChange)
    const wasScroll = this.#input?.source === 'scroll'
    this.#unsubscribeGyro?.()
    this.#unsubscribeGyro = undefined
    this.#unsubscribePage?.()
    this.#unsubscribePage = undefined
    this.#unsubscribeScroll?.()
    this.#unsubscribeScroll = undefined
    this.#scrollMode = undefined
    this.#visible = false
    if (wasScroll)
      this.#resetPointer()
    clearTimeout(this.#releaseTimer)
    this.#stopLoop()
    this.#releaseView()
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    if ((IMG_ATTRIBUTES as readonly string[]).includes(name)) {
      if (value === null)
        this.#img.removeAttribute(name)
      else
        this.#img.setAttribute(name, value)
    }
    switch (name) {
      case 'width':
      case 'height':
        this.style.setProperty(`--_iap-${name}`, dimensionToCss(value))
        break
      case 'src':
      case 'srcset':
      case 'sizes':
        // Hide the previous result until the new image has its own depth.
        this.#estimateToken += 1
        this.#estimatedKey = undefined
        this.#hasDepth = false
        if (this.#active && this.#view) {
          this.#setState('loading')
        }
        else if (this.state === 'error') {
          // A new image deserves a new attempt.
          delete this.dataset.state
          this.#sync()
        }
        break
      case 'src-depth':
      case 'model':
        if (old !== value)
          this.#restart()
        break
      case 'resolution':
        if (this.#view && this.#active)
          void this.#estimate()
        break
      case 'cache-model':
      case 'cache-depth-map':
        // Only read on the next download or estimate.
        break
      case 'disabled':
        this.#sync()
        break
      case 'layer':
        if (this.#view && 'gpu' in this.#view)
          this.#requestRedraw()
        else if (old !== value)
          this.#restart()
        break
      case 'defocus':
        if (value !== null)
          warnFocusRename(name)
        this.#requestRedraw()
        break
      case 'refocus':
        if (value !== null)
          warnFocusRename(name)
        this.#onFocusBlurOnChange()
        break
      case 'focus-blur-on':
        this.#onFocusBlurOnChange()
        break
      case 'invert':
        if (value !== null)
          warnOnce('invert', '`invert` is deprecated: use `multiplier="-1"` (or `multiplier="-1 1"` to reverse one axis).')
        this.#applyInput()
        break
      case 'multiplier':
        this.#applyInput()
        break
      case 'trigger':
        for (const token of triggerTokens(value)) {
          if (token in DEPRECATED_TRIGGERS)
            warnOnce(`trigger ${token}`, `\`trigger="${token}"\` is deprecated: use ${DEPRECATED_TRIGGERS[token]}.`)
        }
        this.#release()
        this.#updateInputs()
        break
      case 'trigger-target':
      case 'trigger-hover-target':
      case 'trigger-scroll-target':
        this.#release()
        this.#updateInputs()
        break
      default:
        this.#requestRedraw()
    }
  }

  // ---- internals -------------------------------------------------------------

  /** Before there is depth, start in the right blur state rather than fading on the first frame. */
  #onFocusBlurOnChange(): void {
    if (!this.#hasDepth) {
      this.#blur = this.focusBlurOn === 'hover'
        ? 0
        : 1
    }
    this.#requestRedraw()
  }

  get #active(): boolean {
    return this.isConnected && !this.disabled
  }

  get #canUseWebGL(): boolean {
    return window.isSecureContext && !!this.srcDepth && this.layer === 'image'
  }

  get #modelOption(): DepthModelOption {
    return this.model ?? getDefaultModel()
  }

  get #modelCache(): ModelCache {
    return this.cacheModel ?? getModelCache()
  }

  get #depthMapCache(): DepthMapCache {
    return this.srcDepth
      ? 'none'
      : this.cacheDepthMap ?? getDepthMapCache()
  }

  /** Key of a model estimate for `url`, before the model is resolved (and the stored depth map's key). */
  #modelKey(url: string): string {
    return `${this.#modelName} ${this.resolution} ${url}`
  }

  /**
   * Whether a stored depth map (`cache-depth-map`) exists for the image, so the
   * element can start without loading the model. Waits for the image to load,
   * as its final URL decides the key.
   */
  async #hasStoredDepth(): Promise<boolean> {
    const cache = this.#depthMapCache
    if (cache === 'none' || this.#forceFresh)
      return false
    await imageSettled(this.#img)
    const url = this.#img.currentSrc || this.#img.src
    if (!url)
      return false
    return hasDepth(`stored ${this.#modelKey(url)}`) || !!await readDepthMap(cache, this.#modelKey(url))
  }

  /** Resolved URL of `src-depth`, or undefined to use a model. */
  get #depthUrl(): string | undefined {
    const value = this.srcDepth
    return value
      ? new URL(value, document.baseURI).href
      : undefined
  }

  get #modelName(): string {
    const option = this.#modelOption
    return typeof option === 'object'
      ? String(option.url)
      : option
  }

  /** The input sources the trigger enables (`manual` alone enables none), and their targets. */
  get #trigger(): ResolvedTrigger {
    return resolveTrigger(this.getAttribute('trigger'), {
      target: this.getAttribute('trigger-target'),
      hover: this.getAttribute('trigger-hover-target'),
      scroll: this.getAttribute('trigger-scroll-target'),
    }, prefersTouchInput())
  }

  /** The element a target names: this image for `self`, the matching element for a selector. */
  #resolveTarget(target: ParallaxTriggerTarget): Element | null {
    if (target === 'self')
      return this
    if (target === 'document')
      return null
    const root = this.getRootNode() as Document | ShadowRoot
    try {
      return root.querySelector(target) ?? (root === document
        ? null
        : document.querySelector(target))
    }
    catch {
      warnOnce(`selector ${target}`, `\`${target}\` is not a valid trigger target: use \`self\`, \`document\` or a CSS selector.`)
      return null
    }
  }

  #setState(state: ParallaxState, error?: unknown): void {
    if (this.dataset.state === state)
      return
    this.dataset.state = state
    if (state === 'ready') {
      this.dispatchEvent(new Event('parallax-ready'))
    }
    else if (state === 'error' || state === 'unsupported') {
      this.dispatchEvent(new CustomEvent<ParallaxErrorDetail>('parallax-error', {
        detail: { state, error },
      }))
    }
  }

  /** Reconcile with the current flags: start, resume, or fall back to a plain image. */
  #sync(): void {
    if (!this.isConnected)
      return
    if (this.disabled) {
      this.#stopLoop()
      this.#releaseView()
      this.#resetPointer()
      this.#setState('static')
      return
    }
    if (this.#view && 'webgl' in this.#view && !this.#canUseWebGL) {
      this.#stopLoop()
      this.#releaseView()
    }
    if (!hasWebGpu() && !this.#canUseWebGL) {
      warnWebGpuUnavailable()
      this.#setState('unsupported', new Error('WebGPU is not available.'))
      return
    }
    if (!this.#visible || (!this.srcDepth && this.#failedModel === this.#modelName))
      return
    if (this.#view) {
      if (this.#hasDepth) {
        this.#setState('ready')
        this.#requestRedraw()
      }
      else if (this.state !== 'error') {
        void this.#estimate()
      }
      return
    }
    // An image that failed stays plain until its source changes or `refresh()`.
    if (this.state === 'error')
      return
    const lifecycle = this.#lifecycle
    if (this.#starting !== lifecycle) {
      this.#starting = lifecycle
      void this.#start(lifecycle).finally(() => {
        if (this.#starting === lifecycle)
          this.#starting = undefined
      })
    }
  }

  /** A pending renderer may finish after its options or visibility changed. */
  #canStart(lifecycle: number): boolean {
    if (lifecycle !== this.#lifecycle || !this.isConnected)
      return false
    if (!this.#visible || this.disabled) {
      this.#setState('static')
      return false
    }
    return true
  }

  /** Start the renderer and load depth for the current image. */
  async #start(lifecycle: number): Promise<void> {
    const modelName = this.#modelName
    this.#setState('loading')
    // A stored depth map renders like a precompiled one: no model to load.
    const precompiled = !!this.srcDepth || await this.#hasStoredDepth()
    if (!this.#canStart(lifecycle))
      return
    try {
      if (!hasWebGpu())
        throw new Error('WebGPU is not available.')
      const gpu = precompiled
        ? await getRenderGpu()
        : (await getModelSession(this.#modelOption, this.#modelCache)).gpu
      if (!this.#canStart(lifecycle))
        return
      const output = surface(gpu, this.#canvas, {
        dpr: [1, 2],
        alphaMode: 'premultiplied',
      })
      try {
        this.#view = {
          gpu,
          output,
          pipeline: createParallaxPipeline(gpu),
        }
      }
      catch (error) {
        output.dispose()
        throw error
      }
    }
    catch (error) {
      if (!this.#canStart(lifecycle))
        return
      if (!this.#canUseWebGL) {
        if (!precompiled)
          this.#failedModel = modelName
        this.#setState('unsupported', error)
        return
      }
      try {
        const { createWebGLRenderer } = await import('./webgl')
        if (!this.#canStart(lifecycle))
          return
        // A canvas that acquired a WebGPU context cannot switch to WebGL.
        const canvas = this.#freshCanvas()
        const webgl = createWebGLRenderer(canvas)
        this.#view = { webgl }
        canvas.addEventListener('webglcontextlost', () => {
          if (this.#canvas !== canvas)
            return
          this.#stopLoop()
          this.#releaseView()
          this.#setState('unsupported', new Error('WebGL context lost.'))
        }, { once: true })
      }
      catch (error) {
        if (this.#canStart(lifecycle))
          this.#setState('unsupported', error)
        return
      }
    }
    this.#measure()
    void this.#estimate()
  }

  async #estimate(): Promise<void> {
    const view = this.#view
    if (!view || !this.#active)
      return
    // Still loading (e.g. `loading="lazy"` not yet in range, or a new `srcset` candidate):
    // wait for `load`, so the estimate uses the source the browser actually picked
    // and does not fetch ahead of the browser's own lazy loading.
    if (!this.#img.complete) {
      if (!this.#hasDepth)
        this.#setState('loading')
      return
    }
    const url = this.#img.currentSrc || this.#img.src
    if (!url) {
      this.#setState('static')
      return
    }
    let depthUrl: string | undefined
    try {
      depthUrl = this.#depthUrl
    }
    catch (error) {
      this.#hasDepth = false
      this.#setState('error', error)
      return
    }
    const modelName = this.#modelName
    const resolution = this.resolution
    const key = depthUrl
      ? `depth ${depthUrl} ${url}`
      : this.#modelKey(url)
    if (key === this.#estimatedKey)
      return
    this.#estimatedKey = key
    const token = ++this.#estimateToken
    const stale = (): boolean => token !== this.#estimateToken || this.#view !== view
    // Keep showing the previous depth while only the model or resolution changes.
    if (!this.#hasDepth)
      this.#setState('loading')

    // A depth map stored on an earlier visit (`cache-depth-map`) skips the model.
    const depthMapCache = this.#depthMapCache
    const storedKey = `stored ${key}`
    let stored: StoredDepthMap | undefined
    let useStored = false
    if (!depthUrl && depthMapCache !== 'none') {
      if (this.#forceFresh) {
        forgetDepth(storedKey)
      }
      else if (hasDepth(storedKey)) {
        useStored = true
      }
      else {
        stored = await readDepthMap(depthMapCache, key)
        if (stale())
          return
        useStored = !!stored
      }
    }

    let session: ModelSession | undefined
    if (!depthUrl && !useStored) {
      try {
        session = await getModelSession(this.#modelOption, this.#modelCache)
      }
      catch (error) {
        if (stale())
          return
        this.#estimatedKey = undefined
        this.#failedModel = modelName
        this.#hasDepth = false
        this.#setState('unsupported', error)
        return
      }
      if (stale())
        return
      // A view made for a precompiled map may live on a device the model cannot write to.
      if (!('gpu' in view) || session.gpu !== view.gpu) {
        this.#estimatedKey = undefined
        this.#releaseView()
        this.#sync()
        return
      }
    }

    // Shared by every element showing this image, so it is estimated once.
    const cacheKey = session
      ? `${session.key} ${resolution} ${url}`
      : useStored
        ? storedKey
        : key
    if (this.#forceFresh) {
      this.#forceFresh = false
      forgetDepth(cacheKey)
    }
    // Set when this element makes the depth map itself, rather than reusing one.
    let made: { source: ParallaxDepthSource, time: number } | undefined
    const timed = async (source: ParallaxDepthSource, work: () => Promise<CachedDepth>): Promise<CachedDepth> => {
      const start = performance.now()
      const result = await work()
      // Include the GPU work, not just submitting it.
      if ('gpu' in view)
        await view.gpu.device.gpu.queue.onSubmittedWorkDone().catch(() => {})
      made = { source, time: performance.now() - start }
      return result
    }
    try {
      const result = await getDepth(cacheKey, () => {
        if (session) {
          return this.#withSource(url, source => timed('model', async () => {
            const result = await estimateDepth(session, source, resolution)
            if (depthMapCache !== 'none') {
              readModelDepth(result)
                .then(map => writeDepthMap(depthMapCache, key, map))
                .catch(() => {})
            }
            return result
          }))
        }
        if (useStored) {
          return this.#withSource(url, source => timed('stored', async () => {
            const map = stored ?? await readDepthMap(depthMapCache, key)
            if (!map)
              throw new Error('[img-auto-parallax] the stored depth map is gone.')
            return {
              kind: 'precompiled',
              frame: readStored(source, map),
            }
          }))
        }
        // Fetch the map alongside the image.
        const depthMap = loadImage(depthUrl!)
        depthMap.catch(() => {})
        return this.#withSource(url, source => timed('precompiled', async () => ({
          kind: 'precompiled',
          frame: readPrecompiled(source, await depthMap),
        })))
      })
      if (stale())
        return
      if (isDisposed(result)) {
        // Evicted before this element got to it: ask again.
        this.#estimatedKey = undefined
        return this.#estimate()
      }
      applyDepth(view, result)
      this.#hasDepth = true
      this.#stats.depthSource = made?.source ?? 'shared'
      this.#stats.depthTime = made?.time ?? null
      this.#draw(view)
    }
    catch (error) {
      if (stale())
        return
      this.#estimatedKey = undefined
      this.#hasDepth = false
      console.warn(depthUrl
        ? `[img-auto-parallax] showing a plain image; could not use depth map ${depthUrl}:`
        : `[img-auto-parallax] showing a plain image for ${url}:`, error)
      this.#setState('error', error)
      return
    }
    if (this.disabled) {
      this.#setState('static')
    }
    else {
      this.#setState('ready')
      this.#requestRedraw()
    }
  }

  /**
   * Run `use` on the pixels of `url`: a snapshot of the visible <img> when they are
   * readable (same origin, or a `crossorigin` the server allowed), so the image is not
   * downloaded twice; otherwise a CORS-enabled copy.
   */
  async #withSource<T>(url: string, use: (source: CanvasImageSource) => Promise<T>): Promise<T> {
    const img = this.#img
    let bitmap: ImageBitmap | undefined
    if (img.complete && img.naturalWidth > 0 && (img.currentSrc || img.src) === url) {
      try {
        // A snapshot, so a `src` change while the estimate is queued cannot swap the pixels.
        bitmap = await createImageBitmap(img)
        if (!isReadable(bitmap)) {
          bitmap.close()
          bitmap = undefined
        }
      }
      catch {
        bitmap = undefined
      }
    }
    try {
      return await use(bitmap ?? await loadImage(url))
    }
    finally {
      bitmap?.close()
    }
  }

  /** Out of view for a while: free the GPU resources; they are rebuilt on the way back. */
  #hibernate(): void {
    if (this.#visible || !this.#view)
      return
    this.#stopLoop()
    this.#estimateToken += 1
    this.#releaseView()
    if (this.state === 'loading' || this.state === 'ready')
      this.#setState('static')
  }

  #releaseView(): void {
    const view = this.#view
    this.#view = undefined
    this.#hasDepth = false
    this.#estimatedKey = undefined
    if (!view)
      return
    if ('webgl' in view) {
      this.#freshCanvas()
      view.webgl.dispose()
      return
    }
    try {
      view.pipeline.dispose()
    }
    catch {}
    try {
      view.output.dispose()
    }
    catch {}
  }

  #freshCanvas(): HTMLCanvasElement {
    const canvas = this.#canvas.cloneNode(false) as HTMLCanvasElement
    this.#canvas.replaceWith(canvas)
    this.#canvas = canvas
    return canvas
  }

  #measure(): void {
    const view = this.#view
    if (!view)
      return
    // Layout size, unaffected by any CSS transform on the element.
    const width = this.offsetWidth
    const height = this.offsetHeight
    this.#box = [width, height]
    if (width > 0 && height > 0) {
      if ('webgl' in view) {
        view.webgl.resize([width, height])
      }
      else {
        // Size the surface in device pixels, the way its own auto-resize does. Given CSS
        // pixels, the next frame is drawn for that size, then auto-resize grows the canvas
        // under it: above 1x the picture stays in the top-left corner until the next redraw.
        const dpr = view.output.dpr
        view.output.resize([
          Math.round(this.#canvas.clientWidth * dpr),
          Math.round(this.#canvas.clientHeight * dpr),
        ])
      }
    }
    this.#readLayout()
    this.#requestRedraw()
  }

  /** `object-fit` / `object-position` set on the element (they compute even though they only apply to the inner <img>). */
  #readLayout(): void {
    const style = getComputedStyle(this)
    const fit = style.objectFit as ObjectFit
    this.#fit = OBJECT_FITS.includes(fit)
      ? fit
      : 'fill'
    this.#position = parseObjectPosition(style.objectPosition)
  }

  #draw(view: RenderView, dt = 1 / 60): void {
    this.#stats.frames += 1
    const params = {
      pointer: this.#pointer,
      strength: this.strength,
      focus: this.focusDepth,
      depthView: this.view === 'depth',
      fit: fitTransform(this.#fit, this.#box, [this.#img.naturalWidth, this.#img.naturalHeight], this.#position),
    }
    if ('webgl' in view) {
      view.webgl.draw(params)
      return
    }
    view.pipeline.draw(view.gpu, view.output, {
      ...params,
      blur: this.focusBlur * this.#blur,
      // Over the image, focus on what is under the pointer itself, whatever the multiplier.
      focusPoint: this.#focusUv ?? [this.#pointer[0] * 0.5 + 0.5, this.#pointer[1] * 0.5 + 0.5],
      follow: this.#follow,
      dt,
      layer: LAYER_INDEX[this.layer],
      cutoff: this.cutoff,
    })
  }

  /** Expose the smoothed pointer to CSS, for your own effects. */
  #writePointerVars(): void {
    this.style.setProperty('--img-auto-parallax-x', this.#pointer[0].toFixed(4))
    this.style.setProperty('--img-auto-parallax-y', this.#pointer[1].toFixed(4))
    this.toggleAttribute('data-active', this.#engaged)
  }

  #requestRedraw(): void {
    this.#dirty = true
    if (this.#raf !== undefined || !this.#view || !this.#hasDepth || this.disabled)
      return
    this.#raf = requestAnimationFrame(this.#tick)
  }

  #stopLoop(): void {
    if (this.#raf !== undefined)
      cancelAnimationFrame(this.#raf)
    this.#raf = undefined
    this.#lastTick = undefined
  }

  #tick = (now: number): void => {
    this.#raf = undefined
    const view = this.#view
    if (!view || !this.#hasDepth || this.disabled) {
      this.#lastTick = undefined
      return
    }
    const swaying = this.idle === 'sway' && !this.#engaged && this.#visible
    if (swaying) {
      const t = now / 1000 + this.#swayPhase
      const [mx, my] = this.#factor('sway')
      this.#target[0] = Math.sin(t * Math.PI * 2 / 7) * 0.6 * mx
      this.#target[1] = Math.sin(t * Math.PI * 2 / 11) * 0.35 * my
    }
    const dt = this.#lastTick === undefined
      ? 1 / 60
      : Math.min(0.1, (now - this.#lastTick) / 1000)
    const ease = easeFactor(dt, this.smoothing)
    let moving = false
    // A pointer steering from outside the image (a `document` or selector hover target)
    // does not pull focus: it only follows a pointer over this image.
    const pointerAway = this.#input?.source === 'hover' && !this.#focusUv
    const steering = this.#engaged && !pointerAway
    const followGoal = steering || swaying
      ? 1
      : 0
    // `focus-blur-on="hover"` keeps depth of field for a pointer over the image: gyro,
    // sway, and `setPointer` steer without one, so the image stays sharp for them.
    const blurGoal = this.focusBlurOn === 'always' || (steering && this.#focusUv)
      ? 1
      : 0
    const supportsFocus = 'gpu' in view
    if (supportsFocus && Math.abs(followGoal - this.#follow) > 1e-3) {
      this.#follow += (followGoal - this.#follow) * easeFactor(dt, 250)
      moving = true
    }
    else {
      this.#follow = followGoal
    }
    if (supportsFocus && Math.abs(blurGoal - this.#blur) > 1e-3) {
      this.#blur += (blurGoal - this.#blur) * easeFactor(dt, 250)
      moving = true
    }
    else {
      this.#blur = blurGoal
    }
    for (const axis of [0, 1] as const) {
      const delta = this.#target[axis] - this.#pointer[axis]
      if (Math.abs(delta) > 1e-4) {
        this.#pointer[axis] += delta * ease
        moving = true
      }
      else {
        this.#pointer[axis] = this.#target[axis]
      }
    }
    if (moving && supportsFocus && this.focusBlur > 0)
      this.#settleUntil = now + 800
    if (!moving && !this.#dirty && !swaying && now > this.#settleUntil) {
      this.#lastTick = undefined
      return
    }
    this.#dirty = false
    try {
      this.#draw(view, dt)
      this.#writePointerVars()
    }
    catch (error) {
      console.warn('[img-auto-parallax] draw failed, showing a plain image:', error)
      this.#releaseView()
      this.#setState('error', error)
      return
    }
    this.#lastTick = now
    this.#raf = requestAnimationFrame(this.#tick)
  }

  #steer(x: number, y: number, source: ParallaxSource): void {
    this.#engaged = true
    this.#input = {
      source,
      x: clamp1(x),
      y: clamp1(y),
    }
    this.#applyInput()
  }

  /** `multiplier` for one source, with the deprecated `invert` on top. */
  #factor(source: ParallaxSource): [number, number] {
    const [x, y] = resolveMultiplier(this.multiplier, source)
    return this.invert
      ? [-x, -y]
      : [x, y]
  }

  /** Aim at the last input, scaled by the current multiplier. */
  #applyInput(): void {
    const input = this.#input
    if (input) {
      const [mx, my] = this.#factor(input.source)
      this.#target[0] = input.x * mx
      this.#target[1] = input.y * my
    }
    this.#requestRedraw()
  }

  #resetPointer(): void {
    this.#engaged = false
    this.#focusUv = null
    this.#hoverInside = false
    this.#input = undefined
    this.#pointer[0] = this.#pointer[1] = this.#target[0] = this.#target[1] = 0
    this.#writePointerVars()
  }

  #release(): void {
    this.#engaged = false
    this.#focusUv = null
    this.#hoverInside = false
    this.#input = undefined
    this.#target[0] = this.#target[1] = 0
    // With `scroll` too, a pointer that leaves hands back to the scroll position.
    if (this.#scrollMode === 'explicit')
      this.#onScroll()
    this.#requestRedraw()
  }

  #onConfigChange = (): void => {
    if (this.model === null)
      this.#restart()
  }

  #updateScrollInput(trigger = this.#trigger): void {
    let nextMode: 'explicit' | 'fallback' | undefined
    if (this.isConnected && trigger.inputs.has('scroll')) {
      if (!trigger.scrollFallback)
        nextMode = 'explicit'
      else if (!hasGyroReading())
        nextMode = 'fallback'
    }
    if (nextMode === this.#scrollMode)
      return
    this.#unsubscribeScroll?.()
    this.#unsubscribeScroll = undefined
    this.#scrollMode = nextMode
    if (nextMode === 'explicit') {
      this.#unsubscribeScroll = subscribeScroll(this.#onScroll)
      this.#onScroll()
    }
    else if (nextMode === 'fallback') {
      const stopScroll = subscribeScroll(this.#onScroll)
      const stopMotion = subscribeReducedMotion((reduced) => {
        if (reduced && this.#input?.source === 'scroll')
          this.#release()
      })
      this.#unsubscribeScroll = () => {
        stopScroll()
        stopMotion()
      }
    }
  }

  /** Subscribe to the shared gyro / page-pointer / scroll sources the trigger needs. */
  #updateInputs(): void {
    const trigger = this.#trigger
    const { inputs, hoverTarget } = trigger
    const wantGyro = this.isConnected && inputs.has('gyro') && gyroAvailable()
    if (wantGyro && !this.#unsubscribeGyro) {
      this.#unsubscribeGyro = subscribeGyro((x, y) => {
        // The first reading takes over from the scroll fallback.
        this.#updateScrollInput()
        if (this.#visible && !this.disabled)
          this.#steer(x, y, 'gyro')
      })
    }
    else if (!wantGyro && this.#unsubscribeGyro) {
      this.#unsubscribeGyro()
      this.#unsubscribeGyro = undefined
    }

    // The image's own pointer events cover a `self` target; anything else watches the page.
    const wantPage = this.isConnected && inputs.has('hover') && hoverTarget !== 'self'
    if (wantPage && !this.#unsubscribePage) {
      this.#unsubscribePage = subscribePagePointer(this.#onPagePointer)
    }
    else if (!wantPage && this.#unsubscribePage) {
      this.#unsubscribePage()
      this.#unsubscribePage = undefined
    }

    this.#updateScrollInput(trigger)
  }

  // -1..1 from just past one edge of the viewport to just past the other, for this image
  // or the target element; for `document`, how far the page has scrolled.
  #onScroll = (): void => {
    if (!this.#visible || this.disabled)
      return
    if (this.#scrollMode === 'fallback' && (this.state !== 'ready' || prefersReducedMotion()))
      return
    const target = this.#trigger.scrollTarget
    if (target === 'document') {
      const page = document.scrollingElement ?? document.documentElement
      this.#steer(
        documentScrollProgress(page.scrollLeft, page.scrollWidth, page.clientWidth),
        documentScrollProgress(page.scrollTop, page.scrollHeight, page.clientHeight),
        'scroll',
      )
      return
    }
    const rect = this.#resolveTarget(target)?.getBoundingClientRect()
    if (!rect?.width || !rect.height)
      return
    this.#steer(
      scrollProgress(rect.left, rect.width, innerWidth),
      scrollProgress(rect.top, rect.height, innerHeight),
      'scroll',
    )
  }

  // Page-wide pointer, for a `document` or selector hover target.
  #onPagePointer = (point: { x: number, y: number } | null): void => {
    if (!this.#visible)
      return
    if (!point) {
      this.#release()
      return
    }
    const rect = this.getBoundingClientRect()
    if (!rect.width || !rect.height)
      return
    const target = this.#trigger.hoverTarget
    if (target === 'document') {
      // Measured from this image's centre and scaled to the viewport,
      // so every image on the page leans toward the cursor together.
      this.#steer(
        (point.x - (rect.left + rect.width / 2)) / Math.max(1, innerWidth / 2),
        (point.y - (rect.top + rect.height / 2)) / Math.max(1, innerHeight / 2),
        'hover',
      )
    }
    else {
      // The pointer over the target element, across its box.
      const box = this.#resolveTarget(target)?.getBoundingClientRect()
      const tu = box?.width
        ? (point.x - box.left) / box.width
        : -1
      const tv = box?.height
        ? (point.y - box.top) / box.height
        : -1
      if (tu < 0 || tu > 1 || tv < 0 || tv > 1) {
        // Leaving hands back to the other inputs; staying outside changes nothing.
        if (this.#hoverInside)
          this.#release()
        return
      }
      this.#hoverInside = true
      this.#steer(tu * 2 - 1, tv * 2 - 1, 'hover')
    }
    const u = (point.x - rect.left) / rect.width
    const v = (point.y - rect.top) / rect.height
    this.#focusUv = u >= 0 && u <= 1 && v >= 0 && v <= 1
      ? [u, v]
      : null
  }

  /** Hover with a `self` target: this image's own pointer events. */
  get #selfHover(): boolean {
    const { inputs, hoverTarget } = this.#trigger
    return inputs.has('hover') && hoverTarget === 'self'
  }

  // The pointer only steers while it is over the image itself.
  #onPointerMove = (event: PointerEvent): void => {
    if (!this.#selfHover)
      return
    if (event.pointerType === 'touch' && this.#unsubscribeGyro)
      return
    const rect = this.getBoundingClientRect()
    if (!rect.width || !rect.height)
      return
    const u = (event.clientX - rect.left) / rect.width
    const v = (event.clientY - rect.top) / rect.height
    this.#steer(u * 2 - 1, v * 2 - 1, 'hover')
    this.#focusUv = [u, v]
  }

  #onPointerLeave = (event: PointerEvent): void => {
    if (!this.#selfHover)
      return
    if (event.pointerType === 'touch' && this.#unsubscribeGyro)
      return
    this.#release()
  }

  // iOS only delivers orientation events after a user gesture grants access.
  /** Whether the last press was a touch (or pen): long-press menus are suppressed only for those. */
  #lastPointerTouch = false

  #onPointerDown = (event: PointerEvent): void => {
    this.#lastPointerTouch = event.pointerType !== 'mouse'
  }

  // Dragging the photo out of the page fights the parallax (Firefox ignores the CSS hint).
  #onDragStart = (event: DragEvent): void => {
    if (this.state === 'ready')
      event.preventDefault()
  }

  // Long-press opens the image menu on Android; keep right-click (Save image…) on desktop.
  #onContextMenu = (event: MouseEvent): void => {
    if (this.state === 'ready' && this.#lastPointerTouch)
      event.preventDefault()
  }

  #onClick = (): void => {
    if (this.#unsubscribeGyro && needsGyroPermission())
      void requestGyroPermission()
  }
}

/** Hand a shared depth result to this element's pipeline. */
function applyDepth(view: RenderView, result: CachedDepth): void {
  if ('webgl' in view) {
    if (result.kind !== 'precompiled')
      throw new Error('WebGL requires a precompiled depth map.')
    view.webgl.setDepth(result.frame)
  }
  else if (result.kind === 'model') {
    view.pipeline.update(result.depth, result.model, result.frame)
  }
  else {
    view.pipeline.setNearness(result.frame)
  }
}

function parseCache<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.includes(value as T)
    ? value as T
    : null
}

/** Resolves once the image has loaded or failed (or has nothing to load). */
function imageSettled(img: HTMLImageElement): Promise<void> {
  if (img.complete)
    return Promise.resolve()
  return new Promise((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true })
    img.addEventListener('error', () => resolve(), { once: true })
  })
}

/** Whether a canvas may read the pixels (drawing a cross-origin image without CORS taints it). */
function isReadable(source: CanvasImageSource): boolean {
  // A fresh canvas each time: once tainted, a canvas stays tainted.
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d')
  if (!context)
    return false
  try {
    context.drawImage(source, 0, 0, 1, 1)
    context.getImageData(0, 0, 1, 1)
    return true
  }
  catch {
    return false
  }
}

/**
 * A CORS-enabled copy of an image, for when the visible <img> is not readable:
 * it keeps the page's own loading behaviour (no `crossorigin` forced on it).
 */
async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.decoding = 'async'
  image.src = url
  await image.decode()
  return image
}

function warnFocusRename(name: string): void {
  warnOnce(name, name === 'defocus'
    ? '`defocus` is deprecated: use `focus-blur` (the `focusBlur` property).'
    : '`refocus` is deprecated: use `focus-blur-on="hover"` (the `focusBlurOn` property).')
}

const warned = new Set<string>()
/** Warn once per page about `key`. */
function warnOnce(key: string, message: string): void {
  if (warned.has(key))
    return
  warned.add(key)
  console.warn(`[img-auto-parallax] ${message}`)
}
