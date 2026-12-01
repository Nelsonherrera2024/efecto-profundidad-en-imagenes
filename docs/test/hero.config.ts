import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/hero-layout.test.mjs'],
    testTimeout: 45_000,
  },
})
