<script setup lang="ts">
import { hasWebGpu, isSupported } from 'img-auto-parallax'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import CodeBlock from './components/CodeBlock.vue'
import DepthEffect from './components/DepthEffect.vue'
import Playground from './components/Playground.vue'
import { parallaxProps, settings } from './composables/settings'
import { gallery } from './gallery'

const GITHUB = 'https://github.com/antfu/img-auto-parallax'

// ---- support status ------------------------------------------------------------------

const support = ref<'checking' | 'ready' | 'unsupported' | 'no-webgpu'>(hasWebGpu()
  ? 'checking'
  : 'no-webgpu')
if (hasWebGpu())
  void isSupported().then(ok => (support.value = ok ? 'ready' : 'unsupported'))
const supportLabel = computed(() => ({
  'checking': 'loading model',
  'ready': 'running on your gpu',
  'unsupported': 'model unavailable · static',
  'no-webgpu': 'no webgpu · plain <img>',
})[support.value])

// ---- manual trigger demo: steer every image from the scroll position -----------------

function onScroll(): void {
  if (settings.trigger !== 'manual')
    return
  for (const image of document.querySelectorAll('img-auto-parallax')) {
    const rect = image.getBoundingClientRect()
    const progress = (rect.top + rect.height / 2) / innerHeight
    image.setPointer(0, Math.max(-1, Math.min(1, (progress - 0.5) * 2)))
  }
}
onMounted(() => addEventListener('scroll', onScroll, { passive: true }))
onBeforeUnmount(() => removeEventListener('scroll', onScroll))

// ---- hero install tabs ------------------------------------------------------------------

const installs = [
  { id: 'pnpm', label: 'pnpm', text: 'pnpm add img-auto-parallax' },
  { id: 'npm', label: 'npm', text: 'npm i img-auto-parallax' },
  { id: 'bun', label: 'bun', text: 'bun add img-auto-parallax' },
  { id: 'prompt', label: 'Prompt', text: 'Read img-auto-parallax.vercel.app and add depth to the photos on my site' },
] as const
const install = ref<(typeof installs)[number]['id']>('pnpm')
const installText = computed(() => installs.find(entry => entry.id === install.value)!.text)
const copied = ref(false)
async function copyInstall(): Promise<void> {
  try {
    await navigator.clipboard.writeText(installText.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1400)
  }
  catch {}
}

// ---- content ------------------------------------------------------------------------------

/** The layers one element stacks, top to bottom. */
const layers = [
  {
    step: '01',
    title: 'image',
    meta: '<img>',
    text: 'A plain <img>, rendered first. It is what you see until depth is ready, and what stays without WebGPU.',
    props: null,
  },
  {
    step: '02',
    title: 'depth map',
    meta: 'view="depth"',
    text: 'A depth model estimates how near every pixel is, on your GPU. The result never leaves it.',
    props: { view: 'depth' },
  },
  {
    step: '03',
    title: 'parallax',
    meta: 'strength · focus-depth',
    text: 'A shader marches the depth layers from near to far, so the foreground slides over what is behind it as you move.',
    props: {},
  },
  {
    step: '04',
    title: 'focus',
    meta: 'defocus',
    text: 'Optional depth of field: whatever is under the pointer stays sharp, and the rest blurs by distance.',
    props: { defocus: 0.9 },
  },
] as const

const steps = [
  {
    id: 'install',
    title: 'install',
    hint: 'add the package',
    code: '# the models ship inside the package\npnpm add img-auto-parallax',
    lang: 'bash',
    filename: 'terminal',
  },
  {
    id: 'register',
    title: 'register',
    hint: 'define the element',
    code: `// registers <img-auto-parallax>
import 'img-auto-parallax/define'

// or configure first, under any tag name
import {
  configure,
  defineImgAutoParallax,
} from 'img-auto-parallax'

configure({ model: 'fastdepth' })
defineImgAutoParallax('depth-img')`,
    lang: 'ts',
    filename: 'main.ts',
  },
  {
    id: 'use',
    title: 'use',
    hint: 'swap your <img>',
    code: `<!-- sizes like an image; your CSS wins -->
<img-auto-parallax
  src="/photo.jpg"
  alt="A mountain lake"
  width="1280" height="960"
  defocus="0.6"
></img-auto-parallax>`,
    lang: 'html',
    filename: 'index.html',
  },
  {
    id: 'bundle',
    title: 'bundle',
    hint: 'vite config',
    code: `// keep the models and wasm resolvable
export default defineConfig({
  optimizeDeps: {
    exclude: ['img-auto-parallax', 'onnxruntime-web'],
  },
})`,
    lang: 'ts',
    filename: 'vite.config.ts',
  },
] as const

const attributes = [
  ['disabled', 'false', 'Behave exactly like a plain <img>: no model, no GPU work.'],
  ['model', 'depth-anything', '`depth-anything` (bundled), `midas` (64 MB, on demand), `fastdepth` (5 MB, bundled), or a registerModel() name.'],
  ['strength', '0.05', 'Maximum displacement, as a fraction of the image height (0–0.3).'],
  ['focus-depth', '0.5', 'Which depth stays still: 0 = background, 1 = foreground.'],
  ['defocus', '0', 'Depth of field (0–1). Focus pulls to whatever is under the pointer, and falls back to focus-depth at rest.'],
  ['refocus', 'false', 'With defocus, bring the whole image back into focus while the pointer is not over it.'],
  ['trigger', 'auto', '`self-hover` (pointer over the image), `page-hover` (pointer anywhere on the page), `gyro`, `both` (self-hover and gyro), `manual`, or `auto`: gyro on touch, self-hover elsewhere.'],
  ['idle', 'none', '`sway` drifts gently while nobody interacts.'],
  ['smoothing', '150', 'Easing time constant in ms. 0 follows the input immediately.'],
  ['invert', 'false', 'Reverse the direction of motion.'],
  ['resolution', '518', 'Long side of the model input in px. Higher is sharper and slower.'],
  ['view', 'image', '`depth` shows the depth map (near is bright), still with parallax.'],
] as const

const members = [
  ['setPointer(x, y)', 'Steer it yourself, x and y in −1…1. setPointer(null) releases control.'],
  ['refresh()', 'Re-run depth estimation for the current image.'],
  ['state', 'static · loading · ready · unsupported · error, reflected as data-state.'],
  ['parallax-ready', 'Event: depth is ready and the effect is live.'],
  ['parallax-error', 'Event: fell back to a static image; detail is { state, error }.'],
  ['load / error', 'Events re-dispatched from the inner <img>.'],
] as const

function inline(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

const heroTag = '<img-auto-parallax src="/forest.jpg" />'

const configureCode = `import { configure, isSupported, preload } from 'img-auto-parallax'

configure({
  // default for elements without a model attribute:
  // 'depth-anything' | 'midas' | 'fastdepth' | name | spec
  model: 'depth-anything',
  onProgress: ({ loaded, total }) => console.log(loaded / total),
})

// start loading before any image is visible
preload()
// true once depth works on this device
await isSupported()`

const stylingCode = `img-auto-parallax {
  width: 100%;
  aspect-ratio: 4 / 3;
  /* fill · contain · cover, like <img> */
  object-fit: cover;
  border-radius: 12px;
}

/* the fallback <img>, and the parallax layer */
img-auto-parallax::part(img) {}
img-auto-parallax::part(canvas) {}

/* the smoothed pointer, −1…1, for your own effects */
img-auto-parallax[data-active] {
  rotate: y calc(var(--img-auto-parallax-x) * 4deg);
}`
</script>

<template>
  <!-- nav -->
  <nav class="border-b border-[var(--line)] bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] top-0 sticky z-40 backdrop-blur-md">
    <div class="px-4 flex gap-6 h-14 items-center sm:px-6">
      <a href="#" class="flex gap-3 items-center" aria-label="img-auto-parallax home">
        <span class="i-ph-stack-simple-fill text-xl text-[var(--strong)]" />
        <span class="text-xl text-[var(--faint)] font-light">/</span>
        <span class="text-[22px] text-[var(--strong)] leading-none font-serif">img-auto-parallax</span>
      </a>
      <div class="text-sm muted gap-5 hidden items-center md:flex">
        <a href="#playground" class="transition hover:text-[var(--text)]">Playground</a>
        <a href="#breakdown" class="transition hover:text-[var(--text)]">Breakdown</a>
        <a href="#depth-effect" class="transition hover:text-[var(--text)]">Lock Screen</a>
        <a href="#usage" class="transition hover:text-[var(--text)]">Install</a>
        <a href="#api" class="transition hover:text-[var(--text)]">API</a>
      </div>
      <div class="ml-auto flex gap-2 items-center">
        <a href="#usage" class="button hidden sm:inline-flex">Get started</a>
        <a :href="GITHUB" class="muted rounded-md grid h-8 w-8 transition place-items-center hover:text-[var(--text)]" aria-label="GitHub">
          <span class="i-ph-github-logo-fill text-lg" />
        </a>
      </div>
    </div>
  </nav>

  <main class="overflow-x-clip">
    <!-- hero: a normal framed image on the page background -->
    <header class="mx-auto px-4 py-14 gap-10 grid max-w-[1320px] min-h-[calc(100svh-56px)] w-full items-center sm:px-6 lg:gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.55fr)]">
      <div>
        <h1 class="text-[clamp(36px,3.9vw,56px)] text-[var(--strong)] leading-none tracking-[-0.01em] font-normal font-serif m-0 whitespace-nowrap">
          img-auto-parallax
        </h1>
        <p class="text-[clamp(22px,2.4vw,30px)] text-[var(--strong)] leading-[1.3] font-light m-0 mt-5">
          Any photo, with depth.<br>A drop-in &lt;img&gt; for the web.
        </p>
        <div class="mt-8 max-w-[25rem] w-full">
          <div class="text-[15px] flex gap-2 items-center" role="tablist" aria-label="Install with">
            <template v-for="(entry, index) in installs" :key="entry.id">
              <span v-if="index" class="text-[var(--faint)]">·</span>
              <button
                type="button"
                role="tab"
                class="p-0 border-0 bg-transparent transition"
                :class="install === entry.id ? 'text-[var(--strong)]' : 'text-[var(--muted)] hover:text-[var(--text)]'"
                :aria-selected="install === entry.id"
                @click="install = entry.id"
              >
                {{ entry.label }}
              </button>
            </template>
          </div>
          <div class="mt-3 bg-[linear-gradient(90deg,var(--line),transparent)] h-px" />
          <!-- fixed height: switching tabs never shifts the layout -->
          <button type="button" class="group text-[15px] text-[var(--text)] leading-[1.6] mt-3 p-0 text-left border-0 bg-transparent flex gap-3 h-[3.2em] w-full items-start" @click="copyInstall">
            <span class="min-w-0" :class="install === 'prompt' ? '' : 'font-mono text-[14px]'">{{ installText }}</span>
            <span class="muted mt-[0.3em] shrink-0 transition group-hover:text-[var(--text)]" :class="copied ? 'i-ph-check' : 'i-ph-copy'" />
          </button>
        </div>
      </div>

      <figure class="panel m-0">
        <div class="panel-head">
          <span class="text-[var(--text)]">forest.jpg</span>
          <span class="flex gap-2 items-center">
            <span class="rounded-full h-1.5 w-1.5" :class="support === 'ready' ? 'bg-[#00ca52]' : support === 'checking' ? 'bg-[#f5a524] animate-pulse' : 'bg-[var(--faint)]'" />
            {{ supportLabel }}
          </span>
        </div>
        <CodeBlock bare class="border-b border-[var(--line)]" lang="html" :code="heroTag" />
        <img-auto-parallax
          v-bind="parallaxProps"
          src="/images/forest.jpg"
          alt="A dirt path through a foggy redwood forest"
          width="1600"
          height="1017"
          class="block"
        />
      </figure>
    </header>

    <!-- playground -->
    <section id="playground" class="container-page py-28 md:py-36">
      <div class="mb-14 text-center">
        <h2 class="heading">
          Playground
        </h2>
        <p class="subheading mt-4">
          Every control is a plain attribute, and drives every image on this page. Drop your own photo anywhere.
        </p>
      </div>
      <Playground />
    </section>

    <!-- breakdown: the layers one tag stacks -->
    <section id="breakdown" class="container-page py-24 md:py-32">
      <div class="mb-12 text-center">
        <h2 class="heading">
          Breakdown
        </h2>
        <p class="subheading mt-4">
          One tag stacks four layers. Each falls back to the one before it, down to a plain image.
        </p>
      </div>
      <ol class="panel m-0 p-0 list-none">
        <li
          v-for="(layer, index) in layers"
          :key="layer.step"
          class="px-3 py-2.5 gap-3 grid items-center sm:px-4 sm:gap-6 sm:grid-cols-[minmax(0,1fr)_320px]"
          :class="index ? 'border-t border-[var(--line)]' : ''"
        >
          <div class="gap-x-3 grid grid-cols-[28px_minmax(0,1fr)]">
            <span class="label pt-1">{{ layer.step }}</span>
            <div class="gap-1 grid">
              <div class="flex flex-wrap gap-x-3 gap-y-1 items-baseline">
                <h3 class="text-lg tracking-[-0.02em] font-normal m-0">
                  {{ layer.title }}
                </h3>
                <span class="label">{{ layer.meta }}</span>
              </div>
              <p class="text-sm muted leading-relaxed m-0 max-w-[52ch]">
                {{ layer.text }}
              </p>
            </div>
          </div>
          <div class="border border-[var(--line)] rounded-md overflow-hidden">
            <img-auto-parallax
              v-if="layer.props"
              v-bind="{ ...parallaxProps, ...layer.props }"
              src="/images/cabin.jpg"
              alt="A living room with a blue couch and potted plants"
              width="1600"
              height="1067"
              loading="lazy"
              class="block"
            />
            <img v-else src="/images/cabin.jpg" alt="A living room with a blue couch and potted plants, as a plain image" width="1600" height="1067" loading="lazy" class="h-auto w-full block">
          </div>
        </li>
      </ol>
    </section>

    <!-- lock-screen depth effect -->
    <section id="depth-effect" class="container-page py-24 md:py-32">
      <div class="mb-16 text-center">
        <h2 class="heading">
          Depth effect, like your lock screen.
        </h2>
        <p class="subheading mt-4">
          Put anything between a photo and its own foreground. Two copies of one image and a clock, nothing else.
        </p>
      </div>
      <DepthEffect />
    </section>

    <!-- install -->
    <section id="usage" class="container-page py-24 md:py-32">
      <div class="mb-12 text-center">
        <h2 class="heading">
          Installation
        </h2>
        <p class="subheading mt-4">
          No model server, no API keys. Depth Anything V2 and FastDepth ship inside the package, and everything runs in the browser.
        </p>
      </div>
      <ol class="m-0 p-0 list-none gap-8 grid">
        <li v-for="(step, index) in steps" :key="step.id" class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
          <div class="gap-1 grid content-start md:pt-2">
            <span class="label">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="text-[17px]">{{ step.title }}</span>
            <span class="text-sm muted">{{ step.hint }}</span>
          </div>
          <CodeBlock :filename="step.filename" line-numbers :code="step.code" :lang="step.lang" />
        </li>
      </ol>
    </section>

    <!-- api -->
    <section id="api" class="container-page py-28 md:py-36">
      <div class="mb-8 flex gap-4 items-end justify-between">
        <h2 class="text-3xl tracking-[-0.02em] font-normal m-0">
          API Reference
        </h2>
        <a :href="`${GITHUB}#readme`" class="text-sm muted transition hover:text-[var(--text)]">README →</a>
      </div>
      <p class="muted text-[15px] leading-relaxed m-0 mb-6 max-w-[72ch]">
        Every <code>&lt;img&gt;</code> attribute is forwarded (<code>src</code>, <code>srcset</code>, <code>sizes</code>, <code>alt</code>, <code>width</code>,
        <code>height</code>, <code>loading</code>, <code>decoding</code>, <code>crossorigin</code>, <code>referrerpolicy</code>, <code>fetchpriority</code>), and <code>object-fit</code> works too.
      </p>

      <div class="panel">
        <div class="panel-head">
          <span class="text-[var(--text)]">attributes</span>
          <span>default</span>
        </div>
        <div v-for="([name, fallback, description], index) in attributes" :key="name" class="px-3 py-3 gap-1 grid md:gap-4 md:grid-cols-[150px_130px_minmax(0,1fr)]" :class="index ? 'border-t border-[var(--line-faint)]' : ''">
          <span class="text-[13px] text-[var(--strong)] font-mono">{{ name }}</span>
          <span class="text-[12px] text-[var(--faint)] font-mono">{{ fallback }}</span>
          <span class="text-sm muted leading-relaxed" v-html="inline(description)" />
        </div>
      </div>

      <div class="mt-4 gap-4 grid lg:grid-cols-2">
        <div class="panel self-start">
          <div class="panel-head">
            <span class="text-[var(--text)]">methods · properties · events</span>
          </div>
          <div v-for="([name, description], index) in members" :key="name" class="px-3 py-3 gap-1 grid" :class="index ? 'border-t border-[var(--line-faint)]' : ''">
            <span class="text-[13px] text-[var(--strong)] font-mono">{{ name }}</span>
            <span class="text-sm muted" v-html="inline(description)" />
          </div>
        </div>
        <div class="gap-4 grid content-start">
          <CodeBlock filename="configure.ts" lang="ts" line-numbers :code="configureCode" />
          <CodeBlock filename="style.css" lang="css" line-numbers :code="stylingCode" />
        </div>
      </div>
    </section>

    <!-- gallery: masonry, images only -->
    <section id="gallery" class="container-page pb-32 pt-24 md:pb-44 md:pt-32">
      <div class="mb-8 flex gap-4 items-end justify-between">
        <h2 class="text-3xl tracking-[-0.02em] font-normal m-0">
          Browse the gallery
        </h2>
        <a href="#playground" class="text-sm muted transition hover:text-[var(--text)]">Tune these ↑</a>
      </div>
      <div class="gap-3 columns-1 lg:columns-3 sm:columns-2">
        <img-auto-parallax
          v-for="image in gallery"
          :key="image.src"
          v-bind="parallaxProps"
          :src="image.src"
          :alt="image.alt"
          :width="image.size[0]"
          :height="image.size[1]"
          loading="lazy"
          class="mb-3 block break-inside-avoid"
          style="border-radius: 8px"
        />
      </div>
      <p class="text-xs muted mt-6">
        Photos from <a href="https://unsplash.com" class="underline underline-offset-2">Unsplash</a>; credits in
        <a :href="`${GITHUB}/blob/main/docs/public/images/CREDITS.md`" class="underline underline-offset-2">CREDITS.md</a>.
      </p>
    </section>
  </main>
</template>
