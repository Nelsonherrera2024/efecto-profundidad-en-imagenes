import { fileURLToPath } from 'node:url'
import { wgslVitePlugin } from 'vgpu/client'
import { defineConfig } from 'vite'

const libSrc = (path: string): string => fileURLToPath(new URL(`../packages/img-auto-parallax/src/${path}`, import.meta.url))

export default defineConfig({
  plugins: [
    wgslVitePlugin(),
  ],
  resolve: {
    alias: [
      {
        find: /^img-auto-parallax\/primitives$/,
        replacement: libSrc('primitives.ts'),
      },
      {
        find: /^img-auto-parallax$/,
        replacement: libSrc('index.ts'),
      },
    ],
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
})
