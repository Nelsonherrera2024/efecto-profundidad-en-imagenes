import type { Buffer, Compute, Effect, Gpu, Surface, Target, Texture } from 'vgpu'
import type { FitTransform } from './fit'
import type { DepthModelSpec } from './models'
import type { PrecompiledFrame, PreparedFrame } from './preprocess'
import { compute, effect, frame, sampler, target, texture } from 'vgpu'
import closeDepthWgsl from './shaders/close-depth.wgsl'
import fillBackgroundWgsl from './shaders/fill-background.wgsl'
import focusWgsl from './shaders/focus.wgsl'
import nearnessTextureWgsl from './shaders/nearness-texture.wgsl'
import normalizeDepthWgsl from './shaders/normalize-depth.wgsl'
import parallaxWgsl from './shaders/parallax.wgsl'
import reduceRangeWgsl from './shaders/reduce-range.wgsl'
import sharpenDepthWgsl from './shaders/sharpen-depth.wgsl'
import upsampleDepthWgsl from './shaders/upsample-depth.wgsl'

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
  /** How the image maps into the box (CSS `object-fit` / `object-position`); see `fitTransform`. */
  readonly fit: FitTransform
  /** 0 = depth parallax, 1 = foreground cut-out, 2 = the whole image as one flat plate, 3 = filled background. */
  readonly layer: 0 | 1 | 2 | 3
  /** Nearness threshold between the foreground and background layers, 0..1. */
  readonly cutoff: number
}

/** Time constant of the focus pull, in seconds. */
const FOCUS_PULL = 0.18

/** An offscreen target's textures, released ahead of the device (`Target` does not type `destroy`). */
function destroyTarget(t: Target): void {
  (t as Target & { destroy?: () => void }).destroy?.()
}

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
  update: (depth: Buffer, model: DepthModelSpec, prepared: Omit<PreparedFrame, 'nchw'>) => void
  /** Store a precompiled nearness map (0..1, near = 1) together with its frame. */
  setNearness: (frame: PrecompiledFrame) => void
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
  /** Nearness at the depth source's resolution (model output, or a map of another size). */
  let lowNearness = storage(4, 'nearness-low')
  let lowBytes = 4
  /** Nearness at the colour image's resolution, edges following the photo. */
  let fullNearness = storage(4, 'nearness-full')
  /** `fullNearness` with occlusion edges snapped to steps: what rendering and focus read. */
  let nearness = storage(4, 'nearness')
  let nearnessBytes = 4
  let depthSize: [number, number] = [1, 1]
  const upsampler: Compute = compute(gpu, upsampleDepthWgsl, { label: `${label}-upsample` })
  const dilater: Compute = compute(gpu, closeDepthWgsl, { label: `${label}-dilate` })
  const eroder: Compute = compute(gpu, closeDepthWgsl, { label: `${label}-erode` })
  const sharpener: Compute = compute(gpu, sharpenDepthWgsl, { label: `${label}-sharpen` })
  /** `nearness` as a filterable texture, which is what the view samples. */
  const nearnessTexture: Target = target(gpu, {
    size: [1, 1],
    format: 'r16float',
    label: `${label}-nearness-texture`,
  })
  const toTexture: Effect = effect(gpu, nearnessTextureWgsl, { label: `${label}-nearness-texture` })
  const bilinear = sampler(gpu, { magFilter: 'linear', minFilter: 'linear' })
  const colourTexture = (size: readonly [number, number], name: string, storageBinding = false): Texture => texture(gpu, {
    kind: '2d',
    size: [size[0], size[1]],
    format: 'rgba8unorm',
    usage: storageBinding
      ? ['texture_binding', 'storage_binding']
      : ['texture_binding', 'copy_dst'],
    label: `${label}-${name}`,
  })
  let colour = colourTexture([1, 1], 'colour')
  let colourSize: [number, number] = [1, 1]
  let hasResult = false
  /** The background fill pyramid (`layer: 3` only), allocated on first use. */
  let filler: Compute | undefined
  let pyramid: Buffer | undefined
  let pyramidBytes = 0
  /** Level 0 of the pyramid as a texture, the photo with the foreground filled in. */
  let filled: Texture | undefined
  /** The cutoff the pyramid was filled for, or undefined when it is stale. */
  let filledCutoff: number | undefined

  function resize(buffer: Buffer, bytes: number, needed: number, name: string): Buffer {
    if (bytes === needed)
      return buffer
    buffer.dispose()
    return storage(needed, name)
  }

  function ensureLow(size: readonly [number, number]): void {
    const needed = size[0] * size[1] * 4
    lowNearness = resize(lowNearness, lowBytes, needed, 'nearness-low')
    lowBytes = needed
  }

  function ensureNearness(size: readonly [number, number]): void {
    const needed = size[0] * size[1] * 4
    if (nearnessBytes !== needed) {
      fullNearness = resize(fullNearness, nearnessBytes, needed, 'nearness-full')
      nearness = resize(nearness, nearnessBytes, needed, 'nearness')
    }
    nearnessBytes = needed
    depthSize = [size[0], size[1]]
  }

  /** Low-res nearness → colour resolution, edges following the photo (needs the colour uploaded). */
  function upsample(low: readonly [number, number], high: readonly [number, number]): void {
    ensureNearness(high)
    upsampler.set({
      uniforms: { low_size: low, high_size: high },
      low: lowNearness,
      colour,
      high: fullNearness,
    })
    upsampler.dispatch(Math.ceil(high[0] / 8), Math.ceil(high[1] / 8))
    sharpen()
  }

  /** Close (`fullNearness` → `nearness` → `fullNearness`), then snap edges into `nearness`. */
  function sharpen(): void {
    const groups = [
      Math.ceil(depthSize[0] / 8),
      Math.ceil(depthSize[1] / 8),
    ] as const
    // About 1 px per 512 px of the long side: wide enough for the slivers a depth
    // model leaves along thin edges, narrow enough to keep real gaps open.
    const radius = Math.max(1, Math.round(Math.max(depthSize[0], depthSize[1]) / 512))
    dilater.set({
      uniforms: { size: depthSize, radius, mode: 0 },
      source: fullNearness,
      closed: nearness,
    })
    dilater.dispatch(groups[0], groups[1])
    eroder.set({
      uniforms: { size: depthSize, radius, mode: 1 },
      source: nearness,
      closed: fullNearness,
    })
    eroder.dispatch(groups[0], groups[1])
    sharpener.set({
      // About 1 px per 768 px of the long side, at most the edge window (4 px).
      uniforms: {
        size: depthSize,
        grow: Math.min(4, Math.max(1, Math.round(Math.max(depthSize[0], depthSize[1]) / 768))),
      },
      nearness: fullNearness,
      sharpened: nearness,
    })
    sharpener.dispatch(groups[0], groups[1])
    if (nearnessTexture.size[0] !== depthSize[0] || nearnessTexture.size[1] !== depthSize[1])
      nearnessTexture.resize(depthSize)
    toTexture.set({
      uniforms: { size: depthSize },
      nearness,
    })
    frame(gpu, current => current.pass({ target: nearnessTexture }, pass => pass.draw(toTexture)))
  }

  /** Fill the background behind everything nearer than `cutoff` (see fill-background.wgsl). */
  function fill(cutoff: number): void {
    filler ??= compute(gpu, fillBackgroundWgsl, { label: `${label}-fill` })
    // Level sizes, halving down to 1×1, packed one after another.
    const levels: { size: [number, number], offset: number }[] = []
    let size: [number, number] = [colourSize[0], colourSize[1]]
    let offset = 0
    for (;;) {
      levels.push({ size, offset })
      offset += size[0] * size[1]
      if (size[0] === 1 && size[1] === 1)
        break
      size = [
        Math.max(1, Math.ceil(size[0] / 2)),
        Math.max(1, Math.ceil(size[1] / 2)),
      ]
    }
    if (pyramidBytes !== offset * 4) {
      pyramid?.dispose()
      pyramid = storage(offset * 4, 'fill')
      pyramidBytes = offset * 4
    }
    if (filled?.size[0] !== colourSize[0] || filled.size[1] !== colourSize[1]) {
      filled?.destroy()
      filled = colourTexture(colourSize, 'filled', true)
    }
    const run = (mode: number, write: typeof levels[number], read: typeof levels[number]): void => {
      filler!.set({
        uniforms: {
          size: write.size,
          other_size: read.size,
          offset: write.offset,
          other_offset: read.offset,
          mode,
          // About 1 px per 512 px of the long side, like the depth closing.
          grow: Math.max(1, Math.round(Math.max(colourSize[0], colourSize[1]) / 512)),
          cutoff,
        },
        nearness,
        colour,
        pyramid: pyramid!,
        filled: filled!,
      })
      filler!.dispatch(Math.ceil(write.size[0] / 8), Math.ceil(write.size[1] / 8))
    }
    run(0, levels[0]!, levels[0]!)
    for (let k = 0; k + 1 < levels.length; k++)
      run(1, levels[k + 1]!, levels[k]!)
    for (let k = levels.length - 2; k >= 0; k--)
      run(2, levels[k]!, levels[k + 1]!)
    filledCutoff = cutoff
  }

  function setColour(rgba: Uint8ClampedArray, size: [number, number]): void {
    if (colour.size[0] !== size[0] || colour.size[1] !== size[1]) {
      colour.destroy()
      colour = colourTexture(size, 'colour')
    }
    gpu.device.queue.gpu.writeTexture({ texture: colour.gpu }, bytes(rgba), { bytesPerRow: size[0] * 4 }, size)
    colourSize = size
    hasResult = true
    filledCutoff = undefined
    snapFocus = true
  }

  return {
    get hasResult() {
      return hasResult
    },

    /** Store a new depth result (still GPU-resident) together with its frame. */
    update(depth: Buffer, model: DepthModelSpec, prepared: Omit<PreparedFrame, 'nchw'>) {
      const count = prepared.depthSize[0] * prepared.depthSize[1]
      ensureLow(prepared.depthSize)
      setColour(prepared.rgba, prepared.colourSize)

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
        nearness: lowNearness,
      })
      normalizer.dispatch(Math.ceil(count / 64))
      upsample(prepared.depthSize, prepared.colourSize)
    },

    setNearness(frame: PrecompiledFrame) {
      setColour(frame.rgba, frame.colourSize)
      const [w, h] = frame.depthSize
      if (w === frame.colourSize[0] && h === frame.colourSize[1]) {
        // A 1:1 map (`precompute --map-size full`) is already refined: use it as is.
        ensureNearness(frame.depthSize)
        fullNearness.write(bytes(frame.nearness))
        sharpen()
        return
      }
      ensureLow(frame.depthSize)
      lowNearness.write(bytes(frame.nearness))
      upsample(frame.depthSize, frame.colourSize)
    },

    draw(currentGpu: Gpu, output: Surface | Target, params: ParallaxParams) {
      const fit = params.fit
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
      if (hasResult && params.layer === 3 && filledCutoff !== params.cutoff)
        fill(params.cutoff)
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
        nearness: nearnessTexture,
        colour,
        focus_state: focusState,
        filled: params.layer === 3 && filled
          ? filled
          : colour,
        bilinear,
      })
      frame(currentGpu, current => current.pass({ target: output }, pass => pass.draw(view)))
    },

    dispose() {
      for (const kernel of [
        view,
        reducer,
        normalizer,
        focuser,
        upsampler,
        dilater,
        eroder,
        sharpener,
        toTexture,
      ])
        kernel.dispose()
      filler?.dispose()
      pyramid?.dispose()
      filled?.destroy()
      destroyTarget(nearnessTexture)
      range.dispose()
      focusState.dispose()
      lowNearness.dispose()
      fullNearness.dispose()
      nearness.dispose()
      colour.destroy()
    },
  }
}
