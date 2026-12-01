import { defineConfig } from 'tsdown'
import { wgslVitePlugin } from 'vgpu/client'

export default defineConfig([
  {
    // The browser library: the custom element and its runtime.
    entry: ['src/index.ts', 'src/define.ts', 'src/types.ts'],
    dts: true,
    platform: 'browser',
    fixedExtension: true,
    plugins: [
      // Compiles .wgsl imports into vgpu shader modules (reflection + checksum).
      wgslVitePlugin(),
    ],
  },
  {
    // Build-time tools: precompiled depth maps (Node API, CLI, Vite plugin).
    entry: ['src/node.ts', 'src/cli.ts', 'src/vite.ts'],
    dts: true,
    platform: 'node',
    fixedExtension: true,
    publint: true,
  },
])
