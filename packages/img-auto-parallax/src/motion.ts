import type { ResolvedTrigger } from './trigger'
import type { ParallaxFocusBlurOn, ParallaxIdle, ParallaxMultiplier, ParallaxSource, ParallaxTrigger, ParallaxTriggerTarget } from './types'
import { gyroAvailable, hasGyroReading, needsGyroPermission, prefersTouchInput, requestGyroPermission, subscribeGyro } from './gyro'
import { resolveMultiplier } from './multiplier'
import { subscribePagePointer } from './page-pointer'
import { scrollProgress, subscribeScroll } from './scroll'
import { documentScrollProgress, resolveTrigger } from './trigger'
import { clamp1, easeFactor } from './utils'

export interface ParallaxMotionOptions {
  /** Element to listen for pointer events on and resolve selector targets against. */
  element?: HTMLElement | null
  trigger?: ParallaxTrigger
  triggerTarget?: ParallaxTriggerTarget | null
  triggerHoverTarget?: ParallaxTriggerTarget | null
  triggerScrollTarget?: ParallaxTriggerTarget | null
  multiplier?: ParallaxMultiplier
  /** @deprecated Use `multiplier: -1`. */
  invert?: boolean
  idle?: ParallaxIdle
  smoothing?: number
  focusDepth?: number
  focusBlur?: number
  focusBlurOn?: ParallaxFocusBlurOn
  /** Whether the controlled element is currently visible (default `true`). */
  visible?: boolean
  /** Called whenever input arrives or configuration changes so the host can wake its render loop. */
  onChange?: () => void
  /** Optional warning callback (e.g. invalid CSS selector target). */
  onWarn?: (key: string, message: string) => void
}

export interface ParallaxMotionFrame {
  /** Smoothed pointer position, -1..1 on each axis. */
  readonly pointer: readonly [number, number]
  /** Where depth-of-field focuses, 0..1 over the element box. */
  readonly focusPoint: readonly [number, number]
  /** 0..1: how much depth-of-field focus follows `focusPoint`. */
  readonly follow: number
  /** 0..1: eased gate multiplied into `focusBlur`. */
  readonly blur: number
  /** Frame delta time in seconds. */
  readonly dt: number
  /** Whether a user input is actively steering. */
  readonly engaged: boolean
  /** True while easing, swaying, or waiting for GPU focus pull to settle. */
  readonly active: boolean
}

/**
 * Source-agnostic input and easing controller for parallax effects: handles hover,
 * gyro, scroll, idle sway, multipliers, exponential smoothing, and depth-of-field focus gating.
 */
export interface ParallaxMotion {
  readonly pointer: readonly [number, number]
  readonly engaged: boolean
  /** Start listening to DOM, pointer, gyro, and scroll inputs. */
  connect: () => void
  /** Stop listening to DOM, pointer, gyro, and scroll inputs. */
  disconnect: () => void
  /** Update any motion option; automatically resubscribes inputs or reapplies multipliers as needed. */
  configure: (options: Partial<ParallaxMotionOptions>) => void
  /** Toggle visibility without disconnecting (pauses gyro/page-pointer/scroll/sway while hidden). */
  setVisible: (visible: boolean) => void
  /** Steer manually with `x`/`y` in -1..1, or pass `null` to release control. */
  setPointer: (x: number | null, y?: number) => void
  /** Immediately reset pointer, target, and engagement to rest. */
  reset: () => void
  /** Set the eased blur gate immediately (e.g. before the first frame is drawn). */
  snapBlur: (blur: number) => void
  /** Re-read scroll progress immediately (e.g. when entering the viewport). */
  sampleScroll: () => void
  /** Advance smoothing, sway, and focus-pull timing to `now` (ms, e.g. from `requestAnimationFrame`). */
  step: (now: number) => ParallaxMotionFrame
  /** Read the current motion state without advancing time (e.g. for an immediate initial draw). */
  peek: () => ParallaxMotionFrame
  /** Reset the internal frame clock when pausing the animation loop. */
  pauseClock: () => void
  dispose: () => void
}

const warnedSelectors = new Set<string>()
function defaultWarn(key: string, message: string): void {
  if (warnedSelectors.has(key))
    return
  warnedSelectors.add(key)
  console.warn(`[img-auto-parallax] ${message}`)
}

export function createParallaxMotion(initial: ParallaxMotionOptions = {}): ParallaxMotion {
  let element: HTMLElement | null = initial.element ?? null
  let trigger: ParallaxTrigger = initial.trigger ?? 'auto'
  let triggerTarget: ParallaxTriggerTarget | null = initial.triggerTarget ?? null
  let triggerHoverTarget: ParallaxTriggerTarget | null = initial.triggerHoverTarget ?? null
  let triggerScrollTarget: ParallaxTriggerTarget | null = initial.triggerScrollTarget ?? null
  let multiplier: ParallaxMultiplier = initial.multiplier ?? 1
  let invert = initial.invert ?? false
  let idle: ParallaxIdle = initial.idle ?? 'none'
  let smoothing = initial.smoothing ?? 150
  let focusDepth = initial.focusDepth
  let focusBlur = initial.focusBlur ?? 0
  let focusBlurOn: ParallaxFocusBlurOn = initial.focusBlurOn ?? 'always'
  let visible = initial.visible ?? true
  let onChange = initial.onChange
  let onWarn = initial.onWarn ?? defaultWarn

  let connected = false
  let listenersAttachedTo: HTMLElement | null = null
  let unsubscribeGyro: (() => void) | undefined
  let unsubscribePage: (() => void) | undefined
  let unsubscribeScroll: (() => void) | undefined
  let scrollMode: 'explicit' | 'fallback' | undefined
  let reducedMotion: MediaQueryList | undefined
  let hoverInside = false
  let focusUv: [number, number] | null = null
  let focusDirty = false

  function setFocusUv(next: [number, number] | null): void {
    if (focusUv?.[0] === next?.[0] && focusUv?.[1] === next?.[1])
      return
    focusUv = next
    focusDirty = true
  }

  const pointer: [number, number] = [0, 0]
  const target: [number, number] = [0, 0]
  let input: { source: ParallaxSource, x: number, y: number } | undefined
  const swayPhase = Math.random() * 77
  let engaged = false
  let lastTick: number | undefined
  let follow = 0
  let blur = focusBlurOn === 'hover'
    ? 0
    : 1
  let settleUntil = 0

  function resolvedTrigger(): ResolvedTrigger {
    return resolveTrigger(trigger, {
      target: triggerTarget,
      hover: triggerHoverTarget,
      scroll: triggerScrollTarget,
    }, prefersTouchInput())
  }

  function resolveTarget(targetSpec: ParallaxTriggerTarget): Element | null {
    if (targetSpec === 'self')
      return element
    if (targetSpec === 'document')
      return null
    const root = (element?.getRootNode() as Document | ShadowRoot | undefined) ?? document
    try {
      return root.querySelector(targetSpec) ?? (root === document
        ? null
        : document.querySelector(targetSpec))
    }
    catch {
      onWarn(`selector ${targetSpec}`, `\`${targetSpec}\` is not a valid trigger target: use \`self\`, \`document\` or a CSS selector.`)
      return null
    }
  }

  function factor(source: ParallaxSource): [number, number] {
    const [x, y] = resolveMultiplier(multiplier, source)
    return invert
      ? [-x, -y]
      : [x, y]
  }

  function applyInput(): void {
    if (input) {
      const [mx, my] = factor(input.source)
      target[0] = input.x * mx
      target[1] = input.y * my
    }
    onChange?.()
  }

  function steer(x: number, y: number, source: ParallaxSource): void {
    engaged = true
    input = {
      source,
      x: clamp1(x),
      y: clamp1(y),
    }
    applyInput()
  }

  function onScroll(): void {
    if (!visible || reducedMotion?.matches)
      return
    const scrollTarget = resolvedTrigger().scrollTarget
    if (scrollTarget === 'document') {
      const page = document.scrollingElement ?? document.documentElement
      steer(
        documentScrollProgress(page.scrollLeft, page.scrollWidth, page.clientWidth),
        documentScrollProgress(page.scrollTop, page.scrollHeight, page.clientHeight),
        'scroll',
      )
      return
    }
    const rect = resolveTarget(scrollTarget)?.getBoundingClientRect()
    if (!rect?.width || !rect.height)
      return
    steer(
      scrollProgress(rect.left, rect.width, innerWidth),
      scrollProgress(rect.top, rect.height, innerHeight),
      'scroll',
    )
  }

  function release(): void {
    engaged = false
    focusUv = null
    hoverInside = false
    input = undefined
    target[0] = target[1] = 0
    if (scrollMode === 'explicit')
      onScroll()
    onChange?.()
  }

  function selfHover(): boolean {
    const { inputs, hoverTarget } = resolvedTrigger()
    return inputs.has('hover') && hoverTarget === 'self'
  }

  function onPagePointer(point: { x: number, y: number } | null): void {
    if (!visible)
      return
    if (!point) {
      release()
      return
    }
    const rect = element?.getBoundingClientRect()
    if (!rect?.width || !rect.height)
      return
    const hoverTarget = resolvedTrigger().hoverTarget
    const u = (point.x - rect.left) / rect.width
    const v = (point.y - rect.top) / rect.height
    const nextFocusUv: [number, number] | null = u >= 0 && u <= 1 && v >= 0 && v <= 1
      ? [u, v]
      : null
    if (hoverTarget === 'document') {
      setFocusUv(nextFocusUv)
      steer(
        (point.x - (rect.left + rect.width / 2)) / Math.max(1, innerWidth / 2),
        (point.y - (rect.top + rect.height / 2)) / Math.max(1, innerHeight / 2),
        'hover',
      )
    }
    else {
      const box = resolveTarget(hoverTarget)?.getBoundingClientRect()
      const tu = box?.width
        ? (point.x - box.left) / box.width
        : -1
      const tv = box?.height
        ? (point.y - box.top) / box.height
        : -1
      if (tu < 0 || tu > 1 || tv < 0 || tv > 1) {
        if (hoverInside)
          release()
        return
      }
      hoverInside = true
      setFocusUv(nextFocusUv)
      steer(tu * 2 - 1, tv * 2 - 1, 'hover')
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (!selfHover() || !element)
      return
    if (event.pointerType === 'touch' && unsubscribeGyro)
      return
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height)
      return
    const u = (event.clientX - rect.left) / rect.width
    const v = (event.clientY - rect.top) / rect.height
    setFocusUv([u, v])
    steer(u * 2 - 1, v * 2 - 1, 'hover')
  }

  function onPointerLeave(event: PointerEvent): void {
    if (!selfHover())
      return
    if (event.pointerType === 'touch' && unsubscribeGyro)
      return
    release()
  }

  function onClick(): void {
    if (unsubscribeGyro && needsGyroPermission())
      void requestGyroPermission()
  }

  function detachElementListeners(): void {
    if (!listenersAttachedTo)
      return
    listenersAttachedTo.removeEventListener('pointermove', onPointerMove)
    listenersAttachedTo.removeEventListener('pointerleave', onPointerLeave)
    listenersAttachedTo.removeEventListener('click', onClick)
    listenersAttachedTo = null
  }

  function syncElementListeners(): void {
    if (!connected || !element) {
      detachElementListeners()
      return
    }
    if (listenersAttachedTo === element)
      return
    detachElementListeners()
    element.addEventListener('pointermove', onPointerMove)
    element.addEventListener('pointerleave', onPointerLeave)
    element.addEventListener('click', onClick)
    listenersAttachedTo = element
  }

  function updateScrollInput(resolved = resolvedTrigger()): void {
    let nextMode: 'explicit' | 'fallback' | undefined
    if (connected && resolved.inputs.has('scroll')) {
      if (!resolved.scrollFallback)
        nextMode = 'explicit'
      else if (!hasGyroReading())
        nextMode = 'fallback'
    }
    if (nextMode === scrollMode)
      return
    unsubscribeScroll?.()
    unsubscribeScroll = undefined
    scrollMode = nextMode
    if (!nextMode)
      return
    const stopScroll = subscribeScroll(onScroll)
    if (nextMode === 'explicit') {
      unsubscribeScroll = stopScroll
      onScroll()
      return
    }
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    reducedMotion = query
    const onMotionChange = (): void => {
      if (query?.matches && input?.source === 'scroll')
        release()
    }
    query?.addEventListener('change', onMotionChange)
    unsubscribeScroll = () => {
      stopScroll()
      query?.removeEventListener('change', onMotionChange)
      reducedMotion = undefined
    }
  }

  function updateInputs(): void {
    const resolved = resolvedTrigger()
    const { inputs, hoverTarget } = resolved
    const wantGyro = connected && inputs.has('gyro') && gyroAvailable()
    if (wantGyro && !unsubscribeGyro) {
      unsubscribeGyro = subscribeGyro((x, y) => {
        // The first reading takes over from the scroll fallback.
        if (scrollMode === 'fallback')
          updateScrollInput()
        if (visible)
          steer(x, y, 'gyro')
      })
    }
    else if (!wantGyro && unsubscribeGyro) {
      unsubscribeGyro()
      unsubscribeGyro = undefined
    }

    const wantPage = connected && inputs.has('hover') && hoverTarget !== 'self'
    if (wantPage && !unsubscribePage) {
      unsubscribePage = subscribePagePointer(onPagePointer)
    }
    else if (!wantPage && unsubscribePage) {
      unsubscribePage()
      unsubscribePage = undefined
    }

    updateScrollInput(resolved)
  }

  return {
    get pointer() {
      return pointer
    },
    get engaged() {
      return engaged
    },

    connect() {
      if (connected)
        return
      connected = true
      syncElementListeners()
      updateInputs()
    },

    disconnect() {
      if (!connected)
        return
      connected = false
      detachElementListeners()
      unsubscribeGyro?.()
      unsubscribeGyro = undefined
      unsubscribePage?.()
      unsubscribePage = undefined
      unsubscribeScroll?.()
      unsubscribeScroll = undefined
      scrollMode = undefined
      lastTick = undefined
    },

    configure(options) {
      let triggerChanged = false
      let multiplierChanged = false
      if ('element' in options && options.element !== element) {
        element = options.element ?? null
        syncElementListeners()
      }
      if ('trigger' in options && options.trigger !== undefined && options.trigger !== trigger) {
        trigger = options.trigger
        triggerChanged = true
      }
      if ('triggerTarget' in options && options.triggerTarget !== triggerTarget) {
        triggerTarget = options.triggerTarget ?? null
        triggerChanged = true
      }
      if ('triggerHoverTarget' in options && options.triggerHoverTarget !== triggerHoverTarget) {
        triggerHoverTarget = options.triggerHoverTarget ?? null
        triggerChanged = true
      }
      if ('triggerScrollTarget' in options && options.triggerScrollTarget !== triggerScrollTarget) {
        triggerScrollTarget = options.triggerScrollTarget ?? null
        triggerChanged = true
      }
      if ('multiplier' in options && options.multiplier !== undefined) {
        multiplier = options.multiplier
        multiplierChanged = true
      }
      if ('invert' in options && options.invert !== undefined && options.invert !== invert) {
        invert = options.invert
        multiplierChanged = true
      }
      if ('idle' in options && options.idle !== undefined)
        idle = options.idle
      if ('smoothing' in options && options.smoothing !== undefined)
        smoothing = options.smoothing
      if ('focusDepth' in options && options.focusDepth !== undefined && options.focusDepth !== focusDepth) {
        if (focusDepth !== undefined)
          focusDirty = true
        focusDepth = options.focusDepth
      }
      if ('focusBlur' in options && options.focusBlur !== undefined) {
        focusBlur = options.focusBlur
        if (focusBlur <= 0)
          settleUntil = 0
      }
      if ('focusBlurOn' in options && options.focusBlurOn !== undefined)
        focusBlurOn = options.focusBlurOn
      if ('visible' in options && options.visible !== undefined)
        visible = options.visible
      if ('onChange' in options)
        onChange = options.onChange
      if ('onWarn' in options && options.onWarn)
        onWarn = options.onWarn

      if (triggerChanged) {
        release()
        updateInputs()
      }
      else if (multiplierChanged) {
        applyInput()
      }
      else {
        onChange?.()
      }
    },

    setVisible(next) {
      visible = next
      if (visible && scrollMode === 'explicit')
        onScroll()
    },

    setPointer(x, y = 0) {
      if (x === null)
        release()
      else
        steer(x, y, 'manual')
    },

    reset() {
      pointer[0] = pointer[1] = target[0] = target[1] = 0
      input = undefined
      engaged = false
      focusUv = null
      hoverInside = false
      follow = 0
      blur = focusBlurOn === 'hover'
        ? 0
        : 1
      settleUntil = 0
      focusDirty = false
      lastTick = undefined
    },

    snapBlur(value) {
      blur = value
    },

    sampleScroll() {
      if (scrollMode === 'explicit')
        onScroll()
    },

    step(now) {
      const swaying = idle === 'sway' && !engaged && visible
      if (swaying) {
        const t = now / 1000 + swayPhase
        const [mx, my] = factor('sway')
        target[0] = Math.sin(t * Math.PI * 2 / 7) * 0.6 * mx
        target[1] = Math.sin(t * Math.PI * 2 / 11) * 0.35 * my
      }
      const dt = lastTick === undefined
        ? 1 / 60
        : Math.min(0.1, (now - lastTick) / 1000)
      const ease = easeFactor(dt, smoothing)
      let moving = false

      const pointerAway = input?.source === 'hover' && !focusUv
      const steering = engaged && !pointerAway
      const followGoal = steering || swaying
        ? 1
        : 0
      const blurGoal = focusBlurOn === 'always' || (steering && focusUv)
        ? 1
        : 0

      if (Math.abs(followGoal - follow) > 1e-3) {
        follow += (followGoal - follow) * easeFactor(dt, 250)
        moving = true
      }
      else {
        follow = followGoal
      }
      if (Math.abs(blurGoal - blur) > 1e-3) {
        blur += (blurGoal - blur) * easeFactor(dt, 250)
        moving = true
      }
      else {
        blur = blurGoal
      }

      for (const axis of [0, 1] as const) {
        const delta = target[axis] - pointer[axis]
        if (Math.abs(delta) > 1e-4) {
          pointer[axis] += delta * ease
          moving = true
        }
        else {
          pointer[axis] = target[axis]
        }
      }

      const blurring = focusBlur > 0 && (blur > 0 || blurGoal > 0)
      if ((moving || focusDirty) && blurring)
        settleUntil = now + 800
      focusDirty = false

      const active = moving || swaying || (blurring && now < settleUntil)
      lastTick = active ? now : undefined

      return {
        pointer: [pointer[0], pointer[1]],
        focusPoint: focusUv
          ? [focusUv[0], focusUv[1]]
          : [pointer[0] * 0.5 + 0.5, pointer[1] * 0.5 + 0.5],
        follow,
        blur,
        dt,
        engaged,
        active,
      }
    },

    peek() {
      return {
        pointer: [pointer[0], pointer[1]],
        focusPoint: focusUv
          ? [focusUv[0], focusUv[1]]
          : [pointer[0] * 0.5 + 0.5, pointer[1] * 0.5 + 0.5],
        follow,
        blur,
        dt: 1 / 60,
        engaged,
        active: false,
      }
    },

    pauseClock() {
      lastTick = undefined
    },

    dispose() {
      this.disconnect()
      this.reset()
    },
  }
}
