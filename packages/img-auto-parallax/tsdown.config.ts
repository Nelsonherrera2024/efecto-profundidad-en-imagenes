import { defineConfig } from 'tsdown'
import { wgslVitePlugin } from 'vgpu/client'

export default defineConfig({
  // The browser library: the custom element and its runtime. `internal` is the
  // helpers shared with img-auto-parallax-build (`packages/img-auto-parallax-build`).
  entry: [
    'src/index.ts',
    'src/define.ts',
    'src/primitives.ts',
    'src/types.ts',
    'src/internal.ts',
  ],
  dts: true,
  platform: 'browser',
  fixedExtension: true,
  publint: true,
  plugins: [
    // Compiles .wgsl imports into vgpu shader modules (reflection + checksum).
    wgslVitePlugin(),
  ],
})
