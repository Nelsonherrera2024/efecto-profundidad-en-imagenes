import { fileURLToPath } from 'node:url'
import Vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import { wgslVitePlugin } from 'vgpu/client'
import { defineConfig } from 'vite'

const src = (path: string): string => fileURLToPath(new URL(`../src/${path}`, import.meta.url))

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
    wgslVitePlugin(),
  ],
  resolve: {
    // Use the library source directly so edits hot-reload in the docs.
    alias: [
      {
        find: /^img-auto-parallax\/define$/,
        replacement: src('define.ts'),
      },
      {
        find: /^img-auto-parallax$/,
        replacement: src('index.ts'),
      },
    ],
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
})
