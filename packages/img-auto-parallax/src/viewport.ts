import type { Gpu, Surface } from 'vgpu'
import type { FitTransform, ObjectFit, ObjectPosition } from './fit'
import { surface } from 'vgpu'
import { CENTRED, fitTransform, parseObjectPosition } from './fit'

const OBJECT_FITS: readonly ObjectFit[] = [
  'fill',
  'contain',
  'cover',
  'none',
  'scale-down',
]

export interface ParallaxViewportOptions {
  /** DPR clamp for the WebGPU surface (default `[1, 2]`). */
  dpr?: [number, number]
  /** Canvas alpha compositing mode (default `'premultiplied'`). */
  alphaMode?: 'premultiplied' | 'opaque'
  /** Element whose layout box & `object-fit`/`object-position` are observed (defaults to `canvas`). */
  host?: HTMLElement
  /** Called whenever the observed box resizes. */
  onResize?: (box: readonly [number, number]) => void
}

/**
 * DPR-aware WebGPU canvas surface paired with layout observation (`ResizeObserver`)
 * and CSS `object-fit` / `object-position` mapping.
 */
export interface ParallaxViewport {
  readonly surface: Surface
  /** Layout size of the host element in CSS px. */
  readonly box: readonly [number, number]
  readonly fit: ObjectFit
  readonly position: ObjectPosition
  /** Re-measure layout & device pixel surface size now. */
  measure: () => void
  /** Re-read `object-fit` / `object-position` from computed style. */
  readLayout: () => void
  /** Map canvas UV to content UV for a source of intrinsic size `[width, height]`. */
  fitTransform: (contentSize: readonly [number, number]) => FitTransform
  dispose: () => void
}

export function createParallaxViewport(
  gpu: Gpu,
  canvas: HTMLCanvasElement,
  options: ParallaxViewportOptions = {},
): ParallaxViewport {
  const host = options.host ?? canvas
  const output = surface(gpu, canvas, {
    dpr: options.dpr ?? [1, 2],
    alphaMode: options.alphaMode ?? 'premultiplied',
  })

  let box: [number, number] = [0, 0]
  let fit: ObjectFit = 'fill'
  let position: ObjectPosition = CENTRED

  function readLayout(): void {
    const style = getComputedStyle(host)
    const computedFit = style.objectFit as ObjectFit
    fit = OBJECT_FITS.includes(computedFit)
      ? computedFit
      : 'fill'
    position = parseObjectPosition(style.objectPosition)
  }

  function measure(): void {
    // Layout size, unaffected by any CSS transform on the element.
    const width = host.offsetWidth
    const height = host.offsetHeight
    box = [width, height]
    if (width > 0 && height > 0) {
      // Size the surface in device pixels, the way its own auto-resize does. Given CSS
      // pixels, the next frame is drawn for that size, then auto-resize grows the canvas
      // under it: above 1x the picture stays in the top-left corner until the next redraw.
      const dpr = output.dpr
      output.resize([
        Math.round(canvas.clientWidth * dpr),
        Math.round(canvas.clientHeight * dpr),
      ])
    }
    readLayout()
    options.onResize?.(box)
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => measure())
    : undefined
  resizeObserver?.observe(host)
  measure()

  return {
    surface: output,
    get box() {
      return box
    },
    get fit() {
      return fit
    },
    get position() {
      return position
    },
    measure,
    readLayout,
    fitTransform(contentSize) {
      return fitTransform(fit, box, contentSize, position)
    },
    dispose() {
      resizeObserver?.disconnect()
      try {
        output.dispose()
      }
      catch {}
    },
  }
}
