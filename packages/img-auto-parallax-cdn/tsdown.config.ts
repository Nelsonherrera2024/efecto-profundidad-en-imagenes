import { cp, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'
import { wgslVitePlugin } from 'vgpu/client'

const root = fileURLToPath(new URL('../img-auto-parallax/', import.meta.url))
const here = fileURLToPath(new URL('.', import.meta.url))
const require = createRequire(join(root, 'package.json'))

/**
 * Everything bundled (library, vgpu, ONNX Runtime), for `<script type="module">`
 * straight from a CDN. The code finds its files with `new URL(…, import.meta.url)`,
 * so they ship at the same relative paths: `../models/*.onnx` from `dist/`, and
 * ONNX Runtime's wasm next to the chunk that loads it. Its glue `.mjs` ships too:
 * loaded cross-origin (always, from a CDN), ONNX Runtime imports that file
 * instead of its inlined copy.
 */
export default defineConfig({
  entry: {
    index: join(root, 'src/index.ts'),
    define: join(root, 'src/define.ts'),
  },
  outDir: join(here, 'dist'),
  platform: 'browser',
  fixedExtension: true,
  dts: false,
  minify: true,
  deps: {
    alwaysBundle: [/.*/],
    onlyBundle: false,
  },
  plugins: [
    wgslVitePlugin(),
  ],
  hooks: {
    'build:done': async () => {
      const ortDist = dirname(require.resolve('onnxruntime-web/webgpu'))
      for (const file of ['ort-wasm-simd-threaded.asyncify.wasm', 'ort-wasm-simd-threaded.asyncify.mjs'])
        await cp(join(ortDist, file), join(here, 'dist', file))
      await mkdir(join(here, 'models'), { recursive: true })
      await cp(join(root, 'models'), join(here, 'models'), { recursive: true })
    },
  },
})
