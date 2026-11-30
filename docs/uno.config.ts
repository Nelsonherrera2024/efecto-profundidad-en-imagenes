import { defineConfig, presetIcons, presetWind4, transformerDirectives, transformerVariantGroup } from 'unocss'

export default defineConfig({
  presets: [
    presetWind4(),
    presetIcons({
      scale: 1.1,
      extraProperties: { 'display': 'inline-block', 'vertical-align': 'middle' },
    }),
  ],
  transformers: [
    transformerDirectives(),
    transformerVariantGroup(),
  ],
  theme: {
    font: {
      sans: 'Geist, ui-sans-serif, system-ui, sans-serif',
      mono: '"Geist Mono", ui-monospace, "SF Mono", Menlo, monospace',
      serif: '"Instrument Serif", ui-serif, Georgia, serif',
    },
  },
  shortcuts: {
    'muted': 'text-[var(--muted)]',
    'container-page': 'mx-auto w-full max-w-[1056px] px-4',
  },
})
