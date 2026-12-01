import { wgslVitePlugin } from 'vgpu/client'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // .wgsl imports, as in the library build.
  plugins: [
    wgslVitePlugin(),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'happy-dom',
  },
})
