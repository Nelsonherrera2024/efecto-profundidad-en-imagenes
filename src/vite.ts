/**
 * Vite plugin: generate depth maps at build (and dev) start, so pages can use
 * `<img-auto-parallax src-depth="photo.depth.png">` with no model in the browser.
 */
import type { Plugin } from 'vite'
import type { PrecomputeOptions } from './node'
import process from 'node:process'
import { precompute } from './node'

export interface DepthMapsPluginOptions extends Omit<PrecomputeOptions, 'cwd' | 'onProgress'> {
  /** Glob(s) relative to the Vite root, e.g. `public/images/*.jpg`. */
  include: string | string[]
}

export function depthMaps(options: DepthMapsPluginOptions): Plugin {
  let root = process.cwd()
  let ran: Promise<void> | undefined
  return {
    name: 'img-auto-parallax:depth-maps',
    configResolved(config) {
      root = config.root
    },
    // Runs before Vite copies `public/`, so the maps ship with the build.
    buildStart() {
      ran ??= (async () => {
        const started = performance.now()
        const result = await precompute(options.include, {
          ...options,
          cwd: root,
          onProgress: ({ output, status, index, total }) => {
            if (status === 'generated')
              this.info(`depth map ${index + 1}/${total}: ${output.slice(root.length + 1)}`)
          },
        })
        const seconds = ((performance.now() - started) / 1000).toFixed(1)
        this.info(`depth maps: ${result.generated.length} generated, ${result.cached.length} up to date (${seconds}s)`)
      })()
      return ran
    },
  }
}
