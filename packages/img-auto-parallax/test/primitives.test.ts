import type { Buffer, Gpu, Surface, Texture } from 'vgpu'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDepthProcessor } from '../src/depth-processor'
import { sourceSize } from '../src/preprocess'
import { createParallaxRenderer } from '../src/renderer'

const computeDispatches: { label: string, x: number, y?: number }[] = []
const computeSets: { label: string, bindings: Record<string, unknown> }[] = []
const createdTextures: { label?: string, usage: readonly string[], size: readonly number[], destroyed: boolean }[] = []

vi.mock('vgpu', () => ({
  compute: (_gpu: unknown, _shader: unknown, opts?: { label?: string }) => ({
    set: vi.fn((bindings: Record<string, unknown>) => {
      computeSets.push({ label: opts?.label ?? '', bindings })
    }),
    dispatch: vi.fn((x: number, y?: number) => {
      computeDispatches.push({ label: opts?.label ?? '', x, y })
    }),
    dispose: vi.fn(),
  }),
  effect: (_gpu: unknown, _shader: unknown, _opts?: { label?: string }) => ({
    set: vi.fn(),
    dispose: vi.fn(),
  }),
  sampler: () => ({}),
  target: (_gpu: unknown, opts: { size: [number, number] }) => {
    const t = {
      size: [...opts.size] as [number, number],
      resize(next: readonly [number, number]) {
        t.size = [next[0], next[1]]
      },
      destroy: vi.fn(),
    }
    return t
  },
  texture: (_gpu: unknown, opts: { size: [number, number], usage: readonly string[], label?: string }) => {
    const record = {
      label: opts.label,
      usage: opts.usage,
      size: [...opts.size],
      destroyed: false,
    }
    createdTextures.push(record)
    return {
      gpu: { label: opts.label },
      view: {},
      size: [...opts.size] as [number, number],
      destroy() {
        record.destroyed = true
      },
    }
  },
  frame: (_gpu: unknown, fn: (current: { pass: (_opts: unknown, draw: (pass: { draw: ReturnType<typeof vi.fn> }) => void) => void }) => void) => {
    fn({
      pass: (_opts, draw) => draw({
        draw: vi.fn(),
      }),
    })
  },
}))

function createMockGpu() {
  const writeTexture = vi.fn()
  const copyExternalImageToTexture = vi.fn()
  const buffers: { label?: string, write: ReturnType<typeof vi.fn>, dispose: ReturnType<typeof vi.fn> }[] = []
  const gpu = {
    device: {
      createBuffer: vi.fn((opts: { label?: string }) => {
        const buf = {
          label: opts.label,
          write: vi.fn(),
          dispose: vi.fn(),
        }
        buffers.push(buf)
        return buf
      }),
      queue: {
        gpu: {
          writeTexture,
          copyExternalImageToTexture,
        },
      },
    },
  } as unknown as Gpu
  return {
    gpu,
    writeTexture,
    copyExternalImageToTexture,
    buffers,
  }
}

describe('sourceSize', () => {
  it('reads VideoFrame-like displayWidth/displayHeight and generic width/height', () => {
    expect(sourceSize({ displayWidth: 1280, displayHeight: 720 } as unknown as CanvasImageSource)).toEqual([1280, 720])
    expect(sourceSize({ width: 640, height: 480 } as unknown as CanvasImageSource)).toEqual([640, 480])
  })
})

describe('createDepthProcessor', () => {
  beforeEach(() => {
    computeDispatches.length = 0
    createdTextures.length = 0
  })

  it('skips upsampling and sharpening when refine: false', () => {
    const { gpu } = createMockGpu()
    const processor = createDepthProcessor(gpu, 'test')
    const guide = {
      size: [64, 64],
    } as unknown as Texture

    processor.fromNearness(new Float32Array(16 * 16), [16, 16], guide, { refine: false })

    expect(processor.hasDepth).toBe(true)
    expect(processor.size).toEqual([16, 16])
    expect(processor.version).toBe(1)
    expect(computeDispatches).toEqual([])
    processor.dispose()
  })

  it('upsamples and sharpens when refine is enabled and guide size differs', () => {
    const { gpu } = createMockGpu()
    const processor = createDepthProcessor(gpu, 'test')
    const guide = {
      size: [32, 24],
    } as unknown as Texture

    processor.fromNearness(new Float32Array(8 * 6), [8, 6], guide)

    expect(processor.hasDepth).toBe(true)
    expect(processor.size).toEqual([32, 24])
    expect(computeDispatches.map(d => d.label)).toEqual([
      'test-upsample',
      'test-dilate',
      'test-erode',
      'test-sharpen',
    ])
    processor.dispose()
  })

  it('normalizes a model buffer directly without upsample/sharpen when refine: false', () => {
    const { gpu } = createMockGpu()
    const processor = createDepthProcessor(gpu, 'model')
    const fakeBuffer = {} as Buffer

    processor.fromModelBuffer(
      fakeBuffer,
      {
        url: 'test.onnx',
        inputName: 'in',
        outputName: 'out',
        normalization: 'unit',
        output: { kind: 'relative' },
      },
      [16, 12],
      {
        size: [64, 48],
      } as unknown as Texture,
      { refine: false },
    )

    expect(processor.size).toEqual([16, 12])
    expect(computeDispatches.map(d => d.label)).toEqual([
      'model-range',
      'model-normalize',
    ])
    processor.dispose()
  })
})

describe('createParallaxRenderer', () => {
  beforeEach(() => {
    computeDispatches.length = 0
    computeSets.length = 0
    createdTextures.length = 0
  })

  it('uploads CPU RGBA, external GPU sources, and binds caller-owned textures without disposing them', () => {
    const { gpu, writeTexture, copyExternalImageToTexture } = createMockGpu()
    const renderer = createParallaxRenderer(gpu, 'render')

    // Initial texture includes render_attachment for copyExternalImageToTexture / drawElementImageToTexture.
    expect(createdTextures[0]?.usage).toContain('render_attachment')

    renderer.setColour({
      rgba: new Uint8ClampedArray(16),
      size: [2, 2],
    })
    expect(writeTexture).toHaveBeenCalledTimes(1)
    expect(renderer.colourSize).toEqual([2, 2])

    const fakeCanvas = { width: 320, height: 180 } as unknown as HTMLCanvasElement
    renderer.setColour(fakeCanvas)
    expect(copyExternalImageToTexture).toHaveBeenCalledTimes(1)
    expect(renderer.colourSize).toEqual([320, 180])

    const externalDestroy = vi.fn()
    const externalTex = {
      gpu: {},
      view: {},
      size: [800, 600],
      destroy: externalDestroy,
    } as unknown as Texture
    renderer.setColour(externalTex)
    expect(renderer.colour).toBe(externalTex)
    expect(renderer.colourSize).toEqual([800, 600])

    const depth = createDepthProcessor(gpu, 'depth')
    depth.fromNearness(new Float32Array(4), [2, 2], undefined, { refine: false })
    renderer.draw({
      size: [800, 600],
    } as unknown as Surface, depth, {
      pointer: [0.1, -0.2],
      strength: 0.03,
      focus: 0.5,
      layer: 'image',
    })

    renderer.dispose()
    depth.dispose()
    expect(externalDestroy).not.toHaveBeenCalled()
  })

  it('snaps focus on the next blurred frame after blur is turned off', () => {
    const { gpu } = createMockGpu()
    const renderer = createParallaxRenderer(gpu, 'render')
    const depth = createDepthProcessor(gpu, 'depth')
    depth.fromNearness(new Float32Array(4), [2, 2], undefined, { refine: false })
    const output = {
      size: [100, 100],
    } as unknown as Surface

    const focusEases = (): number[] => computeSets
      .filter(entry => entry.label === 'render-focus')
      .map(entry => (entry.bindings.uniforms as { ease: number }).ease)

    renderer.draw(output, depth, {
      pointer: [0, 0],
      strength: 0.03,
      focus: 0.2,
      blur: 0.8,
    })
    renderer.draw(output, depth, {
      pointer: [0, 0],
      strength: 0.03,
      focus: 0.5,
      blur: 0.8,
    })
    renderer.draw(output, depth, {
      pointer: [0, 0],
      strength: 0.03,
      focus: 0.5,
      blur: 0,
    })
    renderer.draw(output, depth, {
      pointer: [0, 0],
      strength: 0.03,
      focus: 0.9,
      blur: 0.8,
    })

    const eases = focusEases()
    expect(eases).toHaveLength(3)
    expect(eases[0]).toBe(1)
    expect(eases[1]).toBeLessThan(1)
    expect(eases[2]).toBe(1)

    renderer.dispose()
    depth.dispose()
  })
})
