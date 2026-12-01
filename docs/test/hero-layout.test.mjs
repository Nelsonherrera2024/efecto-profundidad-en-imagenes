// Start the docs with `pnpm dev`. Install Chromium once with
// `pnpm -C docs exec playwright-core install chromium`, then run `pnpm -C docs test:hero`.
// Set DOCS_URL to check another running docs server.
import process from 'node:process'
import { chromium } from 'playwright-core'
import { expect, it, onTestFinished } from 'vitest'

for (const width of [320, 390]) {
  it(`the hero photo stays in place while the tag types and the page scrolls at ${width}px`, async () => {
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await browser.newPage({
      viewport: { width, height: 846 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    })

    // Start sampling before hydration so the initial <img> is observed even on a fast load.
    await page.addInitScript(() => {
      window.heroLayoutSamples = []
      function sample() {
        const figure = document.querySelector('.hero-figure')
        const tag = figure?.querySelector('code')?.textContent.match(/<(img[a-z-]*)/)?.[1]
        const frame = figure?.querySelector('.hero-frame')
        if (tag && frame) {
          const rect = frame.getBoundingClientRect()
          window.heroLayoutSamples.push({
            tag,
            x: rect.left + window.scrollX,
            y: rect.top + window.scrollY,
            width: rect.width,
            height: rect.height,
            scrollY: window.scrollY,
          })
        }
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })

    await page.goto(process.env.DOCS_URL ?? 'http://localhost:5173', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => {
      const tag = window.heroLayoutSamples.at(-1)?.tag
      return tag?.startsWith('img-') && tag !== 'img-auto-parallax'
    })
    await page.mouse.wheel(0, 180)
    await page.waitForFunction(() => {
      const current = window.heroLayoutSamples.at(-1)
      return current?.tag === 'img-auto-parallax' && current.scrollY >= 100
    })

    const samples = await page.evaluate(() => window.heroLayoutSamples)
    const firstTyped = samples.findIndex(sample => sample.tag !== 'img')
    expect(firstTyped, 'expected the initial <img> before typing started').toBeGreaterThan(0)
    const scrolledWhileTyping = samples.some(sample => sample.scrollY > 0 && sample.tag !== 'img' && sample.tag !== 'img-auto-parallax')
    expect(scrolledWhileTyping, 'expected the page to scroll while the tag was still typing').toBe(true)
    const initial = samples[firstTyped - 1]
    expect(initial.width).toBeGreaterThan(0)
    expect(initial.height).toBeGreaterThan(0)
    for (const sample of samples.slice(firstTyped)) {
      for (const key of ['x', 'y', 'width', 'height']) {
        const message = `<${sample.tag}> at scrollY=${sample.scrollY}: frame ${key} changed from ${initial[key]} to ${sample[key]}`
        expect(Math.abs(sample[key] - initial[key]), message).toBeLessThanOrEqual(1)
      }
    }
  })
}
