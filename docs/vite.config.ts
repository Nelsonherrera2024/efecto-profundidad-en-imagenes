import { fileURLToPath } from 'node:url'
import Vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import { wgslVitePlugin } from 'vgpu/client'
import { defineConfig } from 'vite'
import { depthMaps } from '../packages/img-auto-parallax-build/src/vite'
import { code } from './plugins/code'

const src = (path: string): string => fileURLToPath(new URL(`../packages/img-auto-parallax/src/${path}`, import.meta.url))

export default defineConfig({
  plugins: [
    Vue({
      template: {
        compilerOptions: {
          // Rendered by the library, not by Vue.
          isCustomElement: tag => tag === 'img-auto-parallax',
        },
      },
    }),
    UnoCSS(),
    // Highlights every snippet at build time; Shiki never reaches the client.
    code(),
    wgslVitePlugin(),
    // Precompile depth maps for the sample photos (cached; ~4 s per new image).
    depthMaps({ include: 'public/images/*.jpg' }),
  ],
  resolve: {
    // Use the library source directly so edits hot-reload in the docs.
    alias: [
      {
        find: /^img-auto-parallax\/define$/,
        replacement: src('define.ts'),
      },
      {
        find: /^img-auto-parallax\/primitives$/,
        replacement: src('primitives.ts'),
      },
      {
        find: /^img-auto-parallax$/,
        replacement: src('index.ts'),
      },
    ],
  },
  ssgOptions: {
    // The library's element extends HTMLElement: render with jsdom's globals.
    mock: true,
    formatting: 'minify',
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
})
