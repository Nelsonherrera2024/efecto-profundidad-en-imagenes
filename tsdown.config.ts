import { defineConfig } from 'tsdown'
import { wgslVitePlugin } from 'vgpu/client'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/define.ts',
  ],
  dts: true,
  publint: true,
  platform: 'browser',
  fixedExtension: true,
  plugins: [
    // Compiles .wgsl imports into vgpu shader modules (reflection + checksum).
    wgslVitePlugin(),
  ],
})
