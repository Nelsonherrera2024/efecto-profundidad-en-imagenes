<script setup lang="ts">
import { DEFAULTS } from 'img-auto-parallax'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { code } from './code'
import CodeBlock from './components/CodeBlock.vue'
import DepthEffect from './components/DepthEffect.vue'
import GyroBanner from './components/GyroBanner.vue'
import LayerStack from './components/LayerStack.vue'
import Playground from './components/Playground.vue'
import Zoom from './components/Zoom.vue'
import { depthFor, pageProps, usesTouchInput } from './composables/settings'
import { gallery, photos } from './gallery'

const GITHUB = 'https://github.com/antfu/img-auto-parallax'

// ---- hero install tabs ------------------------------------------------------------------

const installs = [
  { id: 'pnpm', label: 'pnpm', text: 'pnpm add img-auto-parallax' },
  { id: 'npm', label: 'npm', text: 'npm i img-auto-parallax' },
  { id: 'bun', label: 'bun', text: 'bun add img-auto-parallax' },
  { id: 'prompt', label: 'prompt', text: 'Read img-auto-parallax.vercel.app and add depth to the photos on my site' },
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
    text: 'A plain <img>, rendered first. It is what you see until depth is ready, and what stays if rendering is unavailable.',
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
    meta: 'focus-blur',
    text: 'Optional depth of field: whatever is under the pointer stays sharp, and the rest blurs by distance.',
    // Keep the blur visible at rest: this row exists to show it.
    props: { 'focus-blur': 0.9, 'focus-blur-on': 'always' },
  },
] as const

const steps = [
  {
    id: 'install',
    code: code('step.install'),
    title: 'install',
    hint: 'add the package',
    filename: 'terminal',
  },
  {
    id: 'register',
    code: code('step.register'),
    title: 'register',
    hint: 'define the element',
    filename: 'main.ts',
  },
  {
    id: 'use',
    code: code('step.use'),
    title: 'use',
    hint: 'swap your <img>',
    filename: 'index.html',
  },
  {
    id: 'bundle',
    code: code('step.bundle'),
    title: 'bundle',
    hint: 'vite config',
    filename: 'vite.config.ts',
  },
  {
    id: 'precompile',
    code: code('step.precompile'),
    title: 'precompile',
    hint: 'optional · see below',
    filename: 'index.html',
  },
] as const

const attributes = [
  ['disabled', 'false', 'Behave exactly like a plain <img>: no model, no GPU work.'],
  ['src-depth', '—', 'A precompiled depth map (grayscale, near is bright), e.g. from `img-auto-parallax-build precompute`. When set, no model or ONNX Runtime is loaded at all.'],
  ['model', 'depth-anything', '`depth-anything` (bundled), `midas` (64 MB, on demand), `fastdepth` (5 MB, bundled), or a registerModel() name.'],
  ['strength', '0.03', 'Maximum displacement, as a fraction of the image height (0–0.3).'],
  ['focus-depth', '0.5', 'Which depth stays still: 0 = background, 1 = foreground.'],
  ['focus-blur', '0', 'Depth of field (0–1): how strongly depths away from the focus blur. Focus pulls to whatever is under the pointer, and falls back to `focus-depth` at rest. Replaces `defocus` (deprecated).'],
  ['focus-blur-on', 'always', 'When the blur shows: `always`, or `hover`: only while a pointer is over the image, sharp otherwise. Replaces `refocus` (deprecated; `refocus` is `focus-blur-on="hover"`).'],
  ['trigger', 'auto', '`hover` (the pointer), `gyro` (device tilt), `scroll` (scrolling), `manual` (only setPointer()), or `auto`: tilt on touch screens (falling back to scroll until tilt readings arrive, unless reduced motion is enabled), hover elsewhere. Combine with spaces, e.g. `hover gyro scroll`. Deprecated: `self-hover` (now `hover`), `page-hover` (`hover` with `trigger-hover-target="document"`), `both` (`hover gyro`).'],
  ['trigger-target', 'self', 'What `hover` and `scroll` follow. `self`: the pointer over this image, and where it sits in the viewport. `document`: the pointer anywhere on the page (every image leans toward it), and how far the page has scrolled. A selector such as `#hero`: the pointer over that element, and where it sits in the viewport (say, the section a sticky image is pinned in).'],
  ['trigger-hover-target', '—', 'What `hover` follows, overriding `trigger-target`.'],
  ['trigger-scroll-target', '—', 'What `scroll` follows, overriding `trigger-target`.'],
  ['idle', 'none', '`sway` drifts gently while nobody interacts.'],
  ['smoothing', '150', 'Easing time constant in ms. 0 follows the input immediately.'],
  ['multiplier', '1', 'Scale the motion: a number (`-1` reverses it, `0` stops it), `x y` per axis (`0 1` keeps it vertical), or JSON with overrides per input source (`hover`, `gyro`, `scroll`, `sway`, `manual`), e.g. `multiplier=\'{"x": -1, "gyro": {"y": 2}}\'` (single-quote the attribute, strict JSON; invalid means 1). The property takes the object itself: Vue, Svelte 5, React 19 and Lit (`.multiplier`) pass it as-is; in React 18 use `JSON.stringify` or a ref. See multiplier.html below.'],
  ['invert', 'false', 'Deprecated: use `multiplier="-1"`, or `multiplier="-1 1"` for one axis.'],
  ['resolution', '518', 'Long side of the model input in px. Higher is sharper and slower.'],
  ['cache-model', 'configure()', 'Where the model this image downloads is kept across visits: `cache-api` (Cache API), `indexeddb`, or `none` (only the HTTP cache). Overrides `configure({ cacheModel })`.'],
  ['cache-depth-map', 'configure()', 'Where this image\'s estimated depth map is kept across visits: `session` (sessionStorage), `indexeddb`, or `none`. A stored map needs no model at all. Overrides `configure({ cacheDepthMap })`.'],
  ['view', 'image', '`depth` shows the depth map (near is bright), still with parallax.'],
] as const

const members = [
  ['setPointer(x, y)', 'Steer it yourself, x and y in −1…1. setPointer(null) releases control.'],
  ['refresh()', 'Re-run depth estimation for the current image, also bypassing (and replacing) a stored depth map. Otherwise depth is estimated once per image and shared by every element showing it.'],
  ['state', 'static · loading · ready · unsupported · error, reflected as data-state.'],
  ['stats', 'A snapshot of live numbers: `depthSource` (`model`, `precompiled`, `stored` or `shared`), `depthTime` (ms to make the depth map, GPU work included) and `frames` (drawn so far; sample twice for a frame rate).'],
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

const heroImages = [
  photos['tokyo-street'],
  photos.bench,
  photos['living-room'],
  photos.sheep,
  photos.umbrellas,
]
const heroIndex = ref(0)
const heroPaused = ref(false)
/** Off screen the loop stops, so a resizing frame never shifts what you are reading. */
const heroInView = ref(true)
const heroFigure = ref<HTMLElement>()
let heroObserver: IntersectionObserver | undefined
const gyroCode = code('gyro')

// The first photo opens as a plain <img>: still and sharp. Then, as in the intro video, the tag
// types out to <img-auto-parallax> and motion and focus ease in. Once only; times are seconds after load.
/** Typing starts once the cross-fade has settled. */
const TYPE_AT = 1.3
const TYPE_FOR = 0.9
/** Motion and focus ease in over this long once the tag is complete. */
const LIVE_FOR = 1.7
const SUFFIX = '-auto-parallax'
/** Marks the caret in the highlighted tag; never shown as text. */
const CARET = '\u2063'
const heroClock = ref(0)
let heroFrame = 0
function playHero(): void {
  cancelAnimationFrame(heroFrame)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    heroClock.value = Infinity
    return
  }
  const start = performance.now()
  const tick = (now: number): void => {
    heroClock.value = (now - start) / 1000
    if (heroClock.value < TYPE_AT + TYPE_FOR + LIVE_FOR)
      heroFrame = requestAnimationFrame(tick)
  }
  heroClock.value = 0
  heroFrame = requestAnimationFrame(tick)
}
// On a slow network the photo and its depth map take a while: show that it is loading, and only
// start the intro (and the 7 s carousel clock) once the current photo is ready to move.
/** The inner <img> has loaded. */
const heroLoaded = ref(heroImages.map(() => false))
/** Each photo settles with a rendered depth map or a plain image. */
const heroDepth = ref<('ready' | 'plain' | undefined)[]>(heroImages.map(() => undefined))
const heroReady = computed(() => heroLoaded.value[heroIndex.value]! && heroDepth.value[heroIndex.value] !== undefined)
/** The intro plays once, and never after another photo has been picked. */
let heroIntroDone = false
function finishHeroIntro(): void {
  heroIntroDone = true
  cancelAnimationFrame(heroFrame)
  heroClock.value = Infinity
}
watch(heroReady, (ready) => {
  if (!ready)
    return
  if (!heroIntroDone) {
    heroIntroDone = true
    playHero()
  }
  restartHero()
})

const heroTyped = computed(() => Math.round(Math.min(1, Math.max(0, (heroClock.value - TYPE_AT) / TYPE_FOR)) * SUFFIX.length))
const heroLive = computed(() => heroTyped.value === SUFFIX.length && heroDepth.value[heroIndex.value] === 'ready')
const heroStatus = computed(() => !heroReady.value
  ? 'loading'
  : heroLive.value
    ? 'live'
    : 'plain image')
/** 0 = a plain image, 1 = the full effect (smootherstep). */
const heroAmount = computed(() => {
  const v = Math.min(1, Math.max(0, (heroClock.value - TYPE_AT - TYPE_FOR) / LIVE_FOR))
  return v * v * v * (v * (6 * v - 15) + 10)
})
const heroTag = computed(() => {
  const typing = heroClock.value > TYPE_AT - 0.4 && heroClock.value < TYPE_AT + TYPE_FOR + 0.4
  const caret = typing && Math.floor(heroClock.value * 4) % 2 === 0
  const tag = code('hero', {
    suffix: SUFFIX.slice(0, heroTyped.value) + (caret ? CARET : ''),
    src: `/${heroImages[heroIndex.value]!.name}`,
  })
  return {
    html: tag.html.map(line => line.replace(CARET, '<span class="hero-caret"></span>')),
    text: tag.text.map(line => line.replace(CARET, '')),
  }
})
/** The demo look, scaled by how far the current photo has come alive. */
function heroProps(index: number): Record<string, unknown> {
  const amount = index === heroIndex.value
    ? heroAmount.value
    : 1
  return {
    ...pageProps,
    'strength': DEFAULTS.strength * amount,
    'focus-blur': pageProps['focus-blur'] * amount,
  }
}
/** The frame follows the current photo's aspect ratio. */
const heroRatio = computed(() => {
  const [width, height] = heroImages[heroIndex.value]!.size
  return width / height
})
/** The photo fading out keeps its effect until it is gone; every other hidden one is a plain, GPU-free image. */
const heroLeaving = ref<number>()
let heroLeaveTimer: ReturnType<typeof setTimeout> | undefined
watch(heroIndex, (_, previous) => {
  // Moving on (or picking another photo) ends the intro: every later photo is live from the start.
  finishHeroIntro()
  heroLeaving.value = previous
  clearTimeout(heroLeaveTimer)
  heroLeaveTimer = setTimeout(() => (heroLeaving.value = undefined), 1000)
})

// Loop every 7 s; pause while the pointer is on the image, and for reduced motion.
let heroTimer: ReturnType<typeof setInterval> | undefined
function restartHero(): void {
  clearInterval(heroTimer)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches)
    return
  heroTimer = setInterval(() => {
    if (!heroPaused.value && heroInView.value && heroReady.value && !document.hidden)
      heroIndex.value = (heroIndex.value + 1) % heroImages.length
  }, 7000)
}
function showHero(index: number): void {
  heroIndex.value = index
  restartHero()
}
onMounted(() => {
  // A phone can already be tilting on first paint. An early tap also copies this
  // photo's settings into the viewer, so its strength must be ready from the start.
  if (usesTouchInput())
    finishHeroIntro()
  // The page is prerendered: an element can finish (or fall back) while the HTML hydrates,
  // before the listeners above exist, so catch up on what already happened.
  heroFigure.value!.querySelectorAll('img-auto-parallax').forEach((element, index) => {
    if (element.complete && element.naturalWidth)
      heroLoaded.value[index] = true
    if (element.state === 'ready')
      heroDepth.value[index] = 'ready'
    else if (element.state === 'unsupported' || element.state === 'error')
      heroDepth.value[index] = 'plain'
  })
  heroObserver = new IntersectionObserver(([entry]) => {
    heroInView.value = !!entry?.isIntersecting
  }, { threshold: 0.5 })
  heroObserver.observe(heroFigure.value!)
})
onBeforeUnmount(() => {
  clearInterval(heroTimer)
  cancelAnimationFrame(heroFrame)
  heroObserver?.disconnect()
  clearTimeout(heroLeaveTimer)
})

const cdn = code('cdn')

const precompile = {
  html: code('precompile.html'),
  vite: code('precompile.vite'),
  cli: code('precompile.cli'),
  node: code('precompile.node'),
}

const precompileOptions = [
  ['include', '—', 'Glob(s) relative to the Vite root (plugin) or `cwd` (Node); positional arguments on the CLI. JPEG and PNG.'],
  ['model', 'depth-anything', '`depth-anything`, `midas`, `fastdepth`, a registered name or a spec. Inference runs on the CPU.'],
  ['resolution', '518', 'Long side of the model input in px, or `full` for the image size; `full` is about 60× slower and usually softer.'],
  ['mapSize', 'model', '`model` writes the model\'s own output (~518 px, a few dozen KB); the browser upsamples it along the photo\'s edges just as it does live, so it looks the same. `full` writes it 1:1 with the photo (several times larger), to inspect or retouch. `--map-size` on the CLI.'],
  ['levels', '128', 'Gray levels in the map (2–256). Fewer compress better; the upsampling smooths the steps, and 128 stays within 2/255 of full precision. `256` keeps it.'],
  ['suffix', '.depth.png', 'Replaces the image extension: `sheep.jpg` → `sheep.depth.png`, written next to it.'],
  ['force', 'false', 'Regenerate even when an image is unchanged.'],
  ['cacheFile', 'node_modules/.cache/…', 'Where the manifest of content hashes, model and resolution lives (plugin and Node only).'],
] as const

const perf = {
  headers: code('perf.headers'),
  cache: code('perf.cache'),
  attributes: code('perf.attributes'),
}

const configureCode = code('configure')

const stylingCode = code('styling')
const multiplierCode = code('multiplier')
</script>

<template>
  <!-- nav -->
  <nav class="border-b border-[var(--line)] bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] top-0 sticky z-40 backdrop-blur-md">
    <div class="px-4 flex gap-6 h-14 items-center sm:px-6">
      <a href="#" class="text-[22px] text-[var(--strong)] leading-none font-serif">img-auto-parallax</a>
      <div class="text-sm muted gap-5 hidden items-center md:flex">
        <a href="#playground" class="transition hover:text-[var(--text)]">Playground</a>
        <a href="#breakdown" class="transition hover:text-[var(--text)]">How it Works</a>
        <a href="#usage" class="transition hover:text-[var(--text)]">Installation</a>
        <a href="#api" class="transition hover:text-[var(--text)]">API</a>
        <a href="#examples" class="transition hover:text-[var(--text)]">Examples</a>
      </div>
      <div class="ml-auto flex gap-2 items-center">
        <a :href="GITHUB" class="muted rounded-md grid h-8 w-8 transition place-items-center hover:text-[var(--text)]" aria-label="GitHub">
          <span class="i-uil-github text-lg" />
        </a>
      </div>
    </div>
  </nav>

  <main class="overflow-x-clip">
    <!-- hero: a normal framed image on the page background -->
    <header class="mx-auto px-4 py-14 gap-10 grid grid-cols-[minmax(0,1fr)] max-w-[1320px] min-h-[calc(100svh-56px)] w-full items-center sm:px-6 lg:gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.55fr)]">
      <div>
        <h1 class="text-[clamp(36px,3.9vw,56px)] text-[var(--strong)] leading-none tracking-[-0.01em] font-normal font-serif m-0 whitespace-nowrap">
          img-auto-parallax
        </h1>
        <p class="text-[clamp(20px,2vw,26px)] text-[var(--strong)] leading-[1.3] font-light m-0 mt-5">
          An &lt;img&gt; drop-in WebComponent that brings any photo to life, right on the device.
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
          <div class="mt-6 flex flex-wrap gap-3">
            <a href="#breakdown" class="button">See how it works</a>
            <a href="#usage" class="button text-[var(--bg)] border-[var(--strong)] bg-[var(--strong)] hover:bg-[var(--text)]">
              Install now <span class="i-ph-arrow-right" />
            </a>
          </div>
        </div>
      </div>

      <figure ref="heroFigure" class="hero-figure m-0 mx-auto" :style="{ '--hero-ratio': heroRatio }" @pointerenter="heroPaused = true" @pointerleave="heroPaused = false">
        <GyroBanner />
        <div class="panel">
          <div class="border-b border-[var(--line)] relative">
            <CodeBlock bare :code="heroTag" />
            <span class="hero-status" :class="heroReady ? (heroLive ? 'live' : '') : 'loading'">
              <span class="hero-dot" />{{ heroStatus }}
            </span>
          </div>
          <!-- photos cross-fading in a loop; each estimates nothing (precompiled maps) -->
          <div class="hero-frame relative overflow-hidden" :class="heroReady ? '' : 'loading'" :aria-busy="!heroReady">
            <img-auto-parallax
              v-for="(image, index) in heroImages"
              :key="image.src"
              v-bind="heroProps(index)"
              :src="image.src"
              :src-depth="depthFor(image.src)"
              :alt="image.alt"
              :disabled="index !== heroIndex && index !== heroLeaving"
              class="transition-opacity duration-1000 inset-0 absolute"
              :class="index === heroIndex ? 'opacity-100' : 'opacity-0 pointer-events-none'"
              :aria-hidden="index === heroIndex ? undefined : 'true'"
              style="width: 100%; height: 100%; object-fit: cover; background: transparent"
              @load="heroLoaded[index] = true"
              @parallax-ready="heroDepth[index] = 'ready'"
              @parallax-error="heroDepth[index] = 'plain'"
            />
            <div class="hero-loading" aria-hidden="true">
              <span class="hero-spinner" />loading depth
            </div>
          </div>
        </div>
        <div class="mt-4 flex gap-1.5 justify-center">
          <button
            v-for="(image, index) in heroImages"
            :key="image.src"
            type="button"
            class="carousel-dot p-0 border-0 rounded-full h-1.5 cursor-pointer transition-all"
            :class="index === heroIndex ? 'w-5 bg-[var(--strong)]' : 'w-1.5 bg-[var(--faint)] hover:bg-[var(--muted)]'"
            :aria-label="`Show ${image.name}`"
            :aria-current="index === heroIndex"
            @click="showHero(index)"
          />
        </div>
      </figure>
    </header>

    <!-- playground -->
    <section id="playground" class="container-page py-28 md:py-36">
      <div class="mb-14 text-center">
        <h2 class="heading">
          Playground
        </h2>
        <p class="subheading mt-4">
          Every control is a plain attribute. Drop your own photo anywhere.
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
              v-bind="{ ...pageProps, ...layer.props }"
              :src="photos.bench.src"
              :src-depth="depthFor(photos.bench.src)"
              :alt="photos.bench.alt"
              :width="photos.bench.size[0]"
              :height="photos.bench.size[1]"
              loading="lazy"
              class="block"
            />
            <img v-else :src="photos.bench.src" :alt="`${photos.bench.alt}, as a plain image`" :width="photos.bench.size[0]" :height="photos.bench.size[1]" loading="lazy" class="h-auto w-full block">
          </div>
        </li>
      </ol>
    </section>

    <!-- exploded view: one photo cut into depth slices -->
    <section id="layers" class="container-page py-24 md:py-32">
      <div class="mb-12 text-center">
        <h2 class="heading">
          Pulled apart
        </h2>
        <p class="subheading mt-4">
          The depth map sorts every pixel from near to far. Cut into five slices and spread out, you can see how a flat photo becomes a stack.
        </p>
      </div>
      <LayerStack />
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
          No model server, no API keys. Depth Anything V2 and FastDepth ship inside the package and run in the browser, or precompile depth maps at build time and skip the model entirely.
        </p>
      </div>
      <ol class="m-0 p-0 list-none gap-8 grid">
        <li v-for="(step, index) in steps" :key="step.id" class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
          <div class="gap-1 grid content-start md:pt-2">
            <span class="label">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="text-[17px]">{{ step.title }}</span>
            <span class="text-sm muted">{{ step.hint }}</span>
          </div>
          <CodeBlock :filename="step.filename" line-numbers :code="step.code" />
        </li>
      </ol>

      <!-- from a CDN -->
      <div id="cdn" class="mt-24">
        <div class="mb-10 text-center">
          <h3 class="heading text-[clamp(26px,3.6vw,36px)]">
            From a CDN
          </h3>
          <p class="subheading mt-4">
            No install and no bundler: <code>img-auto-parallax-cdn</code> is the same library prebundled, so one script tag gives a plain HTML page the element, models included.
          </p>
        </div>
        <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
          <div class="gap-1 grid content-start md:pt-2">
            <span class="label">cdn</span>
            <span class="text-[17px]">script tag</span>
            <span class="text-sm muted">img-auto-parallax-cdn</span>
          </div>
          <div class="gap-3 grid">
            <CodeBlock filename="index.html" line-numbers :code="cdn" />
            <p class="text-sm muted leading-relaxed m-0">
              vgpu and ONNX Runtime are bundled in. The models and ONNX Runtime's wasm sit next to the scripts on the CDN and download only when an image needs depth; with <code>src-depth</code>, never.
              Use the full <code>dist/</code> path, so the files can find each other, and pin an exact version in production. Loading <code>index.mjs</code> and <code>define.mjs</code> from the same version shares one runtime.
            </p>
          </div>
        </div>
      </div>

      <!-- precompiled depth maps -->
      <div id="precompile" class="mt-24">
        <div class="mb-10 text-center">
          <h3 class="heading text-[clamp(26px,3.6vw,36px)]">
            Precompiled depth maps
          </h3>
          <p class="subheading mt-4">
            Run the model once at build time instead of in every visitor's browser. Pages then load only the photo and a small PNG, with no model, ONNX Runtime or wasm. The build tools ship separately: <code>pnpm add -D img-auto-parallax-build</code>.
          </p>
        </div>

        <div class="gap-8 grid">
          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">how it works</span>
              <span class="text-[17px]">src-depth</span>
              <span class="text-sm muted">grayscale PNG, near is bright, any size</span>
            </div>
            <div class="gap-3 grid">
              <CodeBlock filename="index.html" line-numbers :code="precompile.html" />
              <p class="text-sm muted leading-relaxed m-0">
                With <code>src-depth</code> set, the element skips the model entirely; everything else (parallax, <code>focus-blur</code>, <code>view="depth"</code>, layers) works the same.
                Maps from <code>precompute</code> stay at the model's resolution, a few dozen KB; the GPU upsamples them with depth edges snapped to the photo's edges, exactly as it does for a live estimate. A map 1:1 with the photo (<code>mapSize: 'full'</code>) is used as is. <code>model</code> and <code>resolution</code> no longer apply; images without a map keep using the model.
              </p>
            </div>
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">vite</span>
              <span class="text-[17px]">at build time</span>
              <span class="text-sm muted">img-auto-parallax-build/vite</span>
            </div>
            <div class="gap-3 grid">
              <CodeBlock filename="vite.config.ts" line-numbers :code="precompile.vite" />
              <p class="text-sm muted leading-relaxed m-0">
                Maps are written next to each image, so files in <code>public/</code> ship with the build. Unchanged images are skipped, so after the first run (about 4 s per image) starts are instant.
                Generated maps are build output: add <code>*.depth.png</code> to <code>.gitignore</code>, or commit them to skip generation on CI.
              </p>
            </div>
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">cli</span>
              <span class="text-[17px]">any build</span>
              <span class="text-sm muted">npx img-auto-parallax-build precompute</span>
            </div>
            <CodeBlock filename="terminal" line-numbers :code="precompile.cli" />
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">node</span>
              <span class="text-[17px]">your own pipeline</span>
              <span class="text-sm muted">img-auto-parallax-build · Node 22+</span>
            </div>
            <CodeBlock filename="build.ts" line-numbers :code="precompile.node" />
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">options</span>
              <span class="text-[17px]">all three</span>
              <span class="text-sm muted">plugin · cli flags · node</span>
            </div>
            <div class="panel">
              <div class="panel-head">
                <span class="text-[var(--text)]">option</span>
                <span>default</span>
              </div>
              <div v-for="([name, fallback, description], index) in precompileOptions" :key="name" class="px-3 py-3 gap-1 grid md:gap-4 md:grid-cols-[110px_150px_minmax(0,1fr)]" :class="index ? 'border-t border-[var(--line-faint)]' : ''">
                <span class="text-[13px] text-[var(--strong)] font-mono">{{ name }}</span>
                <span class="text-[12px] text-[var(--faint)] font-mono">{{ fallback }}</span>
                <span class="text-sm muted leading-relaxed" v-html="inline(description)" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- performance -->
      <div id="performance" class="mt-24">
        <div class="mb-10 text-center">
          <h3 class="heading text-[clamp(26px,3.6vw,36px)]">
            Performance best practices
          </h3>
          <p class="subheading mt-4">
            A model is tens of MB and a live estimate takes a moment. Ship less, download it once, and estimate each photo only once.
          </p>
        </div>

        <div class="gap-8 grid">
          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">01 · static images</span>
              <span class="text-[17px]">precompile</span>
              <span class="text-sm muted">the biggest win</span>
            </div>
            <p class="muted text-[15px] leading-relaxed m-0 md:pt-2">
              Photos you ship with the site (in <code>public/</code>, a CMS export, a static build) never change between visitors: <a href="#precompile" class="text-[var(--text)] underline underline-offset-3">precompile their depth maps</a> and set <code>src-depth</code>.
              The page then loads a few dozen KB per photo instead of the model, ONNX Runtime and wasm, and the effect is ready as soon as the image is. Keep the live model for images you only know at runtime, like uploads.
            </p>
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">02 · http cache</span>
              <span class="text-[17px]">cache headers</span>
              <span class="text-sm muted">.onnx · .wasm</span>
            </div>
            <div class="gap-3 grid">
              <CodeBlock filename="_headers" line-numbers :code="perf.headers" />
              <p class="text-sm muted leading-relaxed m-0">
                The models are plain files fetched from your server, so the browser's HTTP cache does the rest once they carry a long <code>Cache-Control</code>. Bundlers such as Vite emit them under content-hashed names, so <code>immutable</code> is safe; serve un-hashed copies with a shorter <code>max-age</code>.
                The CDN build gets long-lived caching when you pin an exact version. Browsers still evict large files from the HTTP cache under pressure, which is what the next option covers.
              </p>
            </div>
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">03 · browser storage</span>
              <span class="text-[17px]">cache models &amp; depth</span>
              <span class="text-sm muted">configure() · off by default</span>
            </div>
            <div class="gap-3 grid">
              <CodeBlock filename="main.ts" line-numbers :code="perf.cache" />
              <p class="text-sm muted leading-relaxed m-0">
                <code>cacheModel</code> keeps the downloaded model in the Cache API or IndexedDB, so later visits start without the network. Neither expires on its own; each model keeps one copy, and a new version (a new URL) replaces the old one. <code>cacheDepthMap</code> keeps each estimated depth map: on the next visit the image renders like a precompiled one and the model is not loaded at all.
                <code>session</code> lasts until the tab closes and fits about a dozen maps (sessionStorage holds ~5 MB); <code>indexeddb</code> lasts until cleared. Maps are keyed by model, resolution and image URL, so give changed images a new URL (or call <code>refresh()</code>). Any storage failure (quota, private browsing) simply falls back to computing again.
              </p>
            </div>
          </div>

          <div class="gap-3 grid md:gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
            <div class="gap-1 grid content-start md:pt-2">
              <span class="label">04 · per image</span>
              <span class="text-[17px]">attributes</span>
              <span class="text-sm muted">cache-model · cache-depth-map</span>
            </div>
            <div class="gap-3 grid">
              <CodeBlock filename="index.html" line-numbers :code="perf.attributes" />
              <p class="text-sm muted leading-relaxed m-0">
                Both options also work per image, and win over <code>configure()</code>; <code>none</code> opts an image out. Models are shared by every image, so <code>cache-model</code> applies when that image is the one that downloads it. <code>cache-depth-map</code> is ignored with <code>src-depth</code>, which is already precomputed.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- api -->
    <section id="api" class="container-page py-28 md:py-36">
      <div class="mb-8 flex gap-4 items-end justify-between">
        <h2 class="text-3xl tracking-[-0.02em] font-normal m-0">
          API Reference
        </h2>
      </div>
      <p class="muted text-[15px] leading-relaxed m-0 mb-6 max-w-[72ch]">
        Every <code>&lt;img&gt;</code> attribute is forwarded (<code>src</code>, <code>srcset</code>, <code>sizes</code>, <code>alt</code>, <code>width</code>,
        <code>height</code>, <code>loading</code>, <code>decoding</code>, <code>crossorigin</code>, <code>referrerpolicy</code>, <code>fetchpriority</code>), and <code>object-fit</code> / <code>object-position</code> work too. With <code>loading="lazy"</code>, depth waits for the browser to load the image. Same-origin images, or ones with <code>crossorigin</code>, are read from the page without a second download.
      </p>

      <div class="panel mb-4">
        <div class="panel-head">
          <span class="text-[var(--text)]">requirements</span>
        </div>
        <div class="px-3 py-3 gap-1 grid md:gap-4 md:grid-cols-[150px_minmax(0,1fr)]">
          <span class="text-[13px] text-[var(--strong)] font-mono">https</span>
          <span class="text-sm muted leading-relaxed">
            WebGPU only exists in secure contexts: serve the page over <code>https://</code> (or <code>localhost</code> in development).
            A precompiled <code>src-depth</code> map lets the default image layer use WebGL when a WebGPU adapter is unavailable.
          </span>
        </div>
        <div class="px-3 py-3 border-t border-[var(--line-faint)] gap-1 grid md:gap-4 md:grid-cols-[150px_minmax(0,1fr)]">
          <span class="text-[13px] text-[var(--strong)] font-mono">gyro permission</span>
          <div class="gap-3 grid">
            <span class="text-sm muted leading-relaxed">
              Some devices ask before sharing motion: iOS Safari needs a permission request from a user gesture, and motion events also require HTTPS.
              On touch screens, <code>auto</code> follows scroll position until tilt readings arrive (respecting reduced motion).
              Tap an image to ask for access, or request it with
              <code>getGyroPermission()</code> (<code>'prompt' | 'granted' | 'denied' | 'not-required' | 'unavailable'</code>) and <code>requestGyroPermission()</code>, as the banner on this page does.
            </span>
            <CodeBlock filename="gyro.ts" line-numbers :code="gyroCode" />
          </div>
        </div>
      </div>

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
          <CodeBlock filename="configure.ts" line-numbers :code="configureCode" />
          <CodeBlock filename="style.css" line-numbers :code="stylingCode" />
          <CodeBlock filename="multiplier.html" line-numbers :code="multiplierCode" />
        </div>
      </div>
    </section>

    <!-- examples: masonry, images only -->
    <section id="examples" class="container-page pb-32 pt-24 md:pb-44 md:pt-32">
      <div class="mb-8 flex gap-4 items-end justify-between">
        <h2 class="text-3xl tracking-[-0.02em] font-normal m-0">
          Examples
        </h2>
        <a href="#playground" class="text-sm muted transition hover:text-[var(--text)]">Try your own ↑</a>
      </div>
      <div class="gap-3 columns-1 lg:columns-3 sm:columns-2">
        <img-auto-parallax
          v-for="image in gallery"
          :key="image.src"
          v-bind="pageProps"
          :src="image.src"
          :src-depth="depthFor(image.src)"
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

  <footer class="border-t border-[var(--line)]">
    <div class="text-sm muted container-page py-8 flex flex-wrap gap-x-6 gap-y-2 items-center justify-between">
      <span>
        Powered by <a href="https://vgpu.sh" class="text-[var(--text)] underline underline-offset-2">vgpu</a>
        by <a href="https://vercel.com" class="text-[var(--text)] underline underline-offset-2">Vercel</a>.
      </span>
      <a :href="GITHUB" class="transition hover:text-[var(--text)]">GitHub →</a>
    </div>
  </footer>
  <Zoom />
</template>
