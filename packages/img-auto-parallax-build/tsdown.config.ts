import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'

const internal = fileURLToPath(new URL('../img-auto-parallax/src/internal.ts', import.meta.url))

/**
 * The sources import the library's shared helpers by relative path, so the docs,
 * tests and typecheck run straight from source. The published build imports them
 * from `img-auto-parallax/internal` instead: the built-in models resolve to the
 * files inside the installed `img-auto-parallax`, not to a copy here.
 */
export default defineConfig({
  entry: ['src/node.ts', 'src/cli.ts', 'src/vite.ts'],
  dts: true,
  platform: 'node',
  fixedExtension: true,
  publint: true,
  plugins: [
    {
      name: 'img-auto-parallax:internal',
      resolveId: {
        order: 'pre',
        async handler(id, importer, options) {
          if (!id.endsWith('/src/internal'))
            return
          const resolved = await this.resolve(id, importer, { ...options, skipSelf: true })
          if (resolved?.id === internal || resolved?.id.replace(/\.d\.ts$/, '.ts') === internal)
            return { id: 'img-auto-parallax/internal', external: true }
        },
      },
    },
  ],
})
