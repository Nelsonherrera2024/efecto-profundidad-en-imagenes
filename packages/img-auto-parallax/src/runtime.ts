import type { Buffer, Gpu } from 'vgpu'
import type { DepthModelOption, DepthModelSpec } from './models'
import type { Ort, OrtSession, OrtTensor } from './ort'
import type { PreparedFrame } from './preprocess'
import { DEFAULT_MODEL, resolveModel } from './models'
import { adoptOrtDevice, assertGpuTensor, createSession, fetchModel, loadOrt, withWrappedTensor } from './ort'
import { createPreprocessor } from './preprocess'

export interface ModelProgress {
  /** URL of the model being downloaded. */
  url: string
  /** Bytes downloaded so far. */
  loaded: number
  /** Total bytes, when the server reports it. */
  total?: number
}

export interface ImgAutoParallaxConfig {
  /**
   * Default model for elements without a `model` attribute:
   * `'depth-anything'` (default), `'midas'`, `'fastdepth'`, a registered name, or a spec.
   */
  model: DepthModelOption
  /** Override where ONNX Runtime loads its `.wasm` files from. Only read before the first load. */
  wasmPaths?: string
  /** Model download progress. */
  onProgress?: (progress: ModelProgress) => void
}

const config: ImgAutoParallaxConfig = { model: DEFAULT_MODEL }

interface Core {
  ort: Ort
  supportsF16: boolean
}

let core: Promise<Core> | undefined

/** Fires `change` when the default model changes, so elements can re-estimate. */
export const configEvents: EventTarget = new EventTarget()

/**
 * Configure the shared runtime. Can be called at any time; changing `model`
 * re-estimates every element that has no `model` attribute of its own.
 */
export function configure(options: Partial<ImgAutoParallaxConfig>): void {
  const modelChanged = 'model' in options && options.model !== config.model
  if (options.wasmPaths !== undefined && core && options.wasmPaths !== config.wasmPaths)
    console.warn('[img-auto-parallax] wasmPaths only applies before the first model loads.')
  Object.assign(config, options)
  if (modelChanged)
    configEvents.dispatchEvent(new Event('change'))
}

export function getDefaultModel(): DepthModelOption {
  return config.model
}

let warnedWebGpu = false

/**
 * Report, once per page, that WebGPU could not start and images stay plain.
 * Later failures (more elements, more models) stay quiet.
 */
export function warnWebGpuUnavailable(reason?: unknown): void {
  if (warnedWebGpu)
    return
  warnedWebGpu = true
  const insecure = typeof isSecureContext !== 'undefined' && !isSecureContext
  const hint = insecure
    ? ' WebGPU needs a secure context: serve the page over https:// (or localhost).'
    : ''
  console.warn(`[img-auto-parallax] WebGPU could not start, so images stay plain.${hint}`, ...(reason === undefined
    ? []
    : [reason]))
}

/** Synchronous check: does this browser expose WebGPU at all? */
export function hasWebGpu(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && !!navigator.gpu
}

/** Resolves `true` once the given (or default) model runs on this device, `false` if it cannot. */
export async function isSupported(model: DepthModelOption = config.model): Promise<boolean> {
  return getModelSession(model).then(() => true, () => false)
}

/** Start downloading a model and creating its GPU session ahead of time. */
export function preload(model: DepthModelOption = config.model): Promise<void> {
  return getModelSession(model).then(() => undefined)
}

interface EstimateOptions {
  /** Long side of the model input, in pixels. */
  resolution: number
}

export interface ModelSession {
  readonly gpu: Gpu
  readonly model: DepthModelSpec
  /** Stable identity of the resolved model (its URL). */
  readonly key: string
  /**
   * Run the model on a frame. `consume` receives the GPU-resident result and
   * must use it synchronously; it is released right afterwards.
   */
  estimate: (
    source: CanvasImageSource,
    options: EstimateOptions,
    consume: (depth: Buffer, prepared: PreparedFrame) => void,
  ) => Promise<void>
}

/** vgpu wrapper of ONNX Runtime's device; exists once the first session is created. */
let sharedGpu: Promise<Gpu> | undefined
const sessions = new Map<string, Promise<ModelSession>>()
let preprocessor: ReturnType<typeof createPreprocessor> | undefined

// One device, one queue: inference runs one frame at a time across all models.
let queue: Promise<unknown> = Promise.resolve()

function getCore(): Promise<Core> {
  core ??= (async () => {
    if (!hasWebGpu()) {
      warnWebGpuUnavailable()
      throw new Error('WebGPU is not available.')
    }
    const adapter = await navigator.gpu.requestAdapter().catch((error: unknown) => {
      warnWebGpuUnavailable(error)
      throw error
    })
    if (!adapter) {
      const error = new Error('No WebGPU adapter is available.')
      warnWebGpuUnavailable(error)
      throw error
    }
    const ort = await loadOrt(adapter, config.wasmPaths)
    return {
      ort,
      supportsF16: adapter.features.has('shader-f16'),
    }
  })()
  return core
}

/** The shared session for a model, created on first use and cached. */
export async function getModelSession(option: DepthModelOption): Promise<ModelSession> {
  const { ort, supportsF16 } = await getCore()
  const model = resolveModel(option, supportsF16)
  const key = String(model.url)
  let session = sessions.get(key)
  if (!session) {
    session = createModelSession(ort, model, key, supportsF16)
    sessions.set(key, session)
    // Let a failed download be retried later.
    session.catch((error) => {
      sessions.delete(key)
      console.warn(`[img-auto-parallax] model ${key} unavailable, images stay static:`, error)
    })
  }
  return session
}

async function createModelSession(ort: Ort, model: DepthModelSpec, key: string, supportsF16: boolean): Promise<ModelSession> {
  if (model.requiresF16 && !supportsF16)
    throw new Error(`${model.label ?? key} needs the WebGPU "shader-f16" feature, which this GPU lacks.`)
  const onProgress = config.onProgress
  const bytes = await fetchModel(key, onProgress && ((loaded, total) => onProgress({ url: key, loaded, total })))
  const session: OrtSession = await createSession(ort, bytes, model.label ?? key, { logSeverityLevel: 3 })
  sharedGpu ??= adoptOrtDevice(ort)
  const gpu = await sharedGpu

  async function runOne(
    source: CanvasImageSource,
    options: EstimateOptions,
    consume: (depth: Buffer, prepared: PreparedFrame) => void,
  ): Promise<void> {
    preprocessor ??= createPreprocessor()
    const prepared = preprocessor(source, model, options.resolution)
    const [width, height] = prepared.depthSize
    const input = new ort.Tensor('float32', prepared.nchw, [1, 3, height, width])
    let outputs: Record<string, OrtTensor> | undefined
    try {
      outputs = await session.run({ [model.inputName]: input })
      const raw = assertGpuTensor(outputs[model.outputName], prepared.depthSize, 'img-auto-parallax')
      await withWrappedTensor(gpu, raw, depth => consume(depth, prepared))
    }
    finally {
      for (const tensor of new Set([
        ...Object.values(outputs ?? {}),
        input,
      ])) {
        try {
          tensor.dispose()
        }
        catch {}
      }
    }
  }

  return {
    gpu,
    model,
    key,
    estimate(source, options, consume) {
      const job = queue.then(() => runOne(source, options, consume))
      queue = job.catch(() => undefined)
      return job
    },
  }
}

let standaloneGpu: Promise<Gpu> | undefined

/**
 * A GPU for elements that only render (precompiled depth maps): ONNX Runtime's
 * device when it already exists, otherwise a plain vgpu device, so no model or
 * wasm is ever loaded.
 */
export async function getRenderGpu(): Promise<Gpu> {
  if (sharedGpu)
    return sharedGpu
  standaloneGpu ??= (async () => {
    if (!hasWebGpu())
      throw new Error('WebGPU is not available.')
    const { init } = await import('vgpu')
    return init()
  })()
  standaloneGpu.catch((error: unknown) => {
    warnWebGpuUnavailable(error)
    standaloneGpu = undefined
  })
  return standaloneGpu
}
