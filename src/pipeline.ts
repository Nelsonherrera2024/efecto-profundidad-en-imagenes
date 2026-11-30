import type { Buffer, Compute, Effect, Gpu, Surface, Target } from 'vgpu'
import type { ObjectFit } from './fit'
import type { DepthModelSpec } from './models'
import type { PreparedFrame } from './preprocess'
import { compute, effect, frame } from 'vgpu'
import { fitTransform } from './fit'
import focusWgsl from './shaders/focus.wgsl'
import normalizeDepthWgsl from './shaders/normalize-depth.wgsl'
import parallaxWgsl from './shaders/parallax.wgsl'
import reduceRangeWgsl from './shaders/reduce-range.wgsl'

interface ParallaxParams {
  /** Pointer position over the image, -1..1 on each axis. */
  readonly pointer: readonly [number, number]
  /** Maximum displacement, as a fraction of the image height. */
  readonly strength: number
  /** Nearness (0 far .. 1 near) of the plane that stays still. */
  readonly focus: number
  /** Show the nearness map instead of the photo. */
  readonly depthView: boolean
  /** Depth-of-field blur amount, 0..1. */
  readonly blur: number
  /** Where depth of field focuses, 0..1 over the image (the pointer). */
  readonly focusPoint: readonly [number, number]
  /** 0 focuses at `focus`, 1 at the depth under `focusPoint`. */
  readonly follow: number
  /** Seconds since the previous frame, for easing the focus. */
  readonly dt: number
  /** CSS `object-fit` of the element: how the image maps into its box. */
  readonly fit: ObjectFit
  /** 0 = depth parallax, 1 = foreground cut-out, 2 = the whole image as one flat plate. */
  readonly layer: 0 | 1 | 2
  /** Nearness threshold for the foreground layer, 0..1. */
  readonly cutoff: number
}

/** Time constant of the focus pull, in seconds. */
const FOCUS_PULL = 0.18

function bytes(view: Float32Array | Uint32Array | Uint8ClampedArray): Uint8Array<ArrayBuffer> {
  return new Uint8Array(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength)
}

/**
 * GPU state for one element: a persistent nearness map and colour image,
 * refreshed per inference, and a parallax effect drawn every frame.
 */
export interface ParallaxPipeline {
  readonly hasResult: boolean
  /** Store a new depth result (still GPU-resident) together with its frame. */
  update: (depth: Buffer, model: DepthModelSpec, prepared: PreparedFrame) => void
  draw: (gpu: Gpu, output: Surface | Target, params: ParallaxParams) => void
  dispose: () => void
}

export function createParallaxPipeline(gpu: Gpu, label = 'img-auto-parallax'): ParallaxPipeline {
  const view: Effect = effect(gpu, parallaxWgsl, { label: `${label}-view` })
  const reducer: Compute = compute(gpu, reduceRangeWgsl, { label: `${label}-range` })
  const normalizer: Compute = compute(gpu, normalizeDepthWgsl, { label: `${label}-normalize` })
  const focuser: Compute = compute(gpu, focusWgsl, { label: `${label}-focus` })
  const storage = (size: number, name: string): Buffer => gpu.device.createBuffer({
    size: Math.max(4, size),
    usage: ['storage', 'copy_dst'],
    label: `${label}-${name}`,
  })

  const range = storage(8, 'range')
  const focusState = storage(4, 'focus')
  /** Snap the focus on the next draw instead of easing (new image). */
  let snapFocus = true
  let nearness = storage(4, 'nearness')
  let nearnessBytes = 4
  let depthSize: [number, number] = [1, 1]
  let colour = storage(4, 'colour')
  let colourBytes = 4
  let colourSize: [number, number] = [1, 1]
  let hasResult = false

  return {
    get hasResult() {
      return hasResult
    },

    /** Store a new depth result (still GPU-resident) together with its frame. */
    update(depth: Buffer, model: DepthModelSpec, prepared: PreparedFrame) {
      const count = prepared.depthSize[0] * prepared.depthSize[1]
      if (nearnessBytes !== count * 4) {
        nearness.dispose()
        nearness = storage(count * 4, 'nearness')
        nearnessBytes = count * 4
      }
      depthSize = prepared.depthSize

      range.write(bytes(new Uint32Array([0xFFFFFFFF, 0])))
      reducer.set({
        uniforms: { count },
        depth,
        range,
      })
      reducer.dispatch(1)
      const metric = model.output.kind === 'metric'
        ? model.output
        : undefined
      normalizer.set({
        uniforms: {
          count,
          mode: metric ? 0 : 1,
          near_meters: metric?.near ?? 0.35,
          far_meters: metric?.far ?? 10,
        },
        depth,
        range,
        nearness,
      })
      normalizer.dispatch(Math.ceil(count / 64))

      const needed = prepared.colourSize[0] * prepared.colourSize[1] * 4
      if (colourBytes !== needed) {
        colour.dispose()
        colour = storage(needed, 'colour')
        colourBytes = needed
      }
      colour.write(bytes(prepared.rgba))
      colourSize = prepared.colourSize
      hasResult = true
      snapFocus = true
    },

    draw(currentGpu: Gpu, output: Surface | Target, params: ParallaxParams) {
      const fit = fitTransform(params.fit, output.size, colourSize)
      if (hasResult && params.blur > 0) {
        focuser.set({
          uniforms: {
            // The pointer is over the element's box; the depth map is in image space.
            point: [
              params.focusPoint[0] * fit.scale[0] + fit.offset[0],
              params.focusPoint[1] * fit.scale[1] + fit.offset[1],
            ],
            follow: params.follow,
            focus: params.focus,
            ease: snapFocus
              ? 1
              : 1 - Math.exp(-params.dt / FOCUS_PULL),
            depth_size: depthSize,
          },
          nearness,
          focus_state: focusState,
        })
        focuser.dispatch(1)
        snapFocus = false
      }
      view.set({
        uniforms: {
          resolution: output.size,
          depth_size: depthSize,
          colour_size: colourSize,
          pointer: params.pointer,
          strength: params.strength,
          focus: params.focus,
          has_result: hasResult ? 1 : 0,
          view: params.depthView ? 1 : 0,
          blur: params.blur,
          fit_scale: fit.scale,
          fit_offset: fit.offset,
          layer: params.layer,
          cutoff: params.cutoff,
        },
        nearness,
        colour,
        focus_state: focusState,
      })
      frame(currentGpu, current => current.pass({ target: output }, pass => pass.draw(view)))
    },

    dispose() {
      range.dispose()
      focusState.dispose()
      nearness.dispose()
      colour.dispose()
    },
  }
}
