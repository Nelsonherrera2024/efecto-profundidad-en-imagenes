<script setup lang="ts">
import type { ImgAutoParallaxElement } from 'img-auto-parallax'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { parallaxProps } from '../composables/settings'
import CodeBlock from './CodeBlock.vue'
import RangeControl from './controls/RangeControl.vue'

// A lock screen whose clock sits between the photo and its own foreground:
// two copies of one image, the top one drawing only what is nearer than `cutoff`.

const cutoff = ref(0.62)

const background = ref<ImgAutoParallaxElement>()
const foreground = ref<ImgAutoParallaxElement>()

// Both layers follow one pointer, so they move as a single picture.
function steer(event: PointerEvent): void {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
  background.value?.setPointer(x, y)
  foreground.value?.setPointer(x, y)
}
function release(): void {
  background.value?.setPointer(null)
  foreground.value?.setPointer(null)
}

// Both layers move as one plate (\`flat\` + \`foreground\` share a plane), like an
// iPhone wallpaper, so nothing behind the subject is ever revealed. Motion stays subtle.
const layerProps = computed(() => ({
  ...parallaxProps.value,
  trigger: 'manual',
  strength: Math.min(parallaxProps.value.strength, 0.04),
}))

// ---- a live clock -----------------------------------------------------------------

const now = ref(new Date())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => (timer = setInterval(() => (now.value = new Date()), 10_000)))
onBeforeUnmount(() => clearInterval(timer))
const time = computed(() => now.value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: false }))
const date = computed(() => now.value.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))

const code = computed(() => `<div class="lock-screen">
  <img-auto-parallax src="/giraffe.jpg"
    layer="flat" cutoff="${cutoff.value}" trigger="manual" />
  <time class="clock">${time.value}</time>
  <img-auto-parallax src="/giraffe.jpg"
    layer="foreground" cutoff="${cutoff.value}" trigger="manual" />
</div>

<script type="module">
  import 'img-auto-parallax/define'

  const screen = document.querySelector('.lock-screen')
  const layers = screen.querySelectorAll('img-auto-parallax')
  // one pointer drives both layers
  screen.onpointermove = (e) => {
    const r = screen.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * 2 - 1
    const y = ((e.clientY - r.top) / r.height) * 2 - 1
    layers.forEach(layer => layer.setPointer(x, y))
  }
  screen.onpointerleave = () => layers.forEach(l => l.setPointer(null))
    </scr` + `ipt>`)
</script>

<template>
  <div class="gap-12 grid items-start lg:gap-16 lg:grid-cols-[auto_minmax(0,1fr)]">
    <!-- the phone -->
    <div class="mx-auto gap-6 grid justify-items-center">
      <div class="phone">
        <div class="screen" @pointermove="steer" @pointerleave="release">
          <img-auto-parallax
            ref="background"
            v-bind="layerProps"
            layer="flat"
            :cutoff="cutoff"
            src="/images/giraffe.jpg"
            alt="A giraffe against a cloudy sky"
            class="layer"
          />
          <time class="clock" aria-hidden="true">{{ time }}</time>
          <img-auto-parallax
            ref="foreground"
            v-bind="layerProps"
            layer="foreground"
            :cutoff="cutoff"
            src="/images/giraffe.jpg"
            alt=""
            aria-hidden="true"
            class="layer"
          />

          <!-- lock-screen chrome, above everything -->
          <div class="island" />
          <div class="status">
            <span>{{ time }}</span>
            <span class="flex gap-1 items-center">
              <span class="i-ph-cell-signal-full-fill" />
              <span class="i-ph-wifi-high-bold" />
              <span class="i-ph-battery-full-fill text-base" />
            </span>
          </div>
          <div class="date">
            {{ date }}
          </div>
          <div class="actions">
            <span class="action"><span class="i-ph-flashlight-fill" /></span>
            <span class="action"><span class="i-ph-camera-fill" /></span>
          </div>
          <div class="home" />
        </div>
      </div>
      <div class="w-[280px]">
        <RangeControl v-model="cutoff" label="cutoff" :min="0.3" :max="0.9" :step="0.01" :format="{ maximumFractionDigits: 2 }" />
      </div>
    </div>

    <!-- how it is built -->
    <div class="gap-5 grid min-w-0 content-start">
      <ol class="muted text-[15px] leading-relaxed m-0 p-0 list-none gap-3 grid">
        <li><span class="label label-strong mr-2">01</span>The photo with <code>layer="flat"</code>: it moves as one plate, like a wallpaper.</li>
        <li><span class="label label-strong mr-2">02</span>Your content, here the clock, stacked on top.</li>
        <li><span class="label label-strong mr-2">03</span>The same photo again with <code>layer="foreground"</code>: only what is nearer than <code>cutoff</code> is drawn, in lockstep with the plate, so the subject overlaps the clock.</li>
      </ol>
      <CodeBlock filename="lock-screen.html" lang="html" line-numbers :code="code" />
    </div>
  </div>
</template>

<style scoped>
.phone {
  width: 300px;
  aspect-ratio: 9 / 19.5;
  padding: 11px;
  border-radius: 52px;
  background: #111;
  box-shadow:
    0 0 0 1px var(--line),
    inset 0 0 0 1px rgb(255 255 255 / 0.08),
    0 30px 80px -20px rgb(0 0 0 / 0.6);
}

.screen {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 42px;
  background: #000;
  color: #fff;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}

.layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: transparent;
  border-radius: inherit;
}

.clock {
  position: absolute;
  top: 15.5%;
  left: 0;
  right: 0;
  text-align: center;
  font:
    600 92px/1 Geist,
    system-ui,
    sans-serif;
  letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums;
  color: rgb(255 255 255 / 0.92);
  text-shadow: 0 2px 24px rgb(0 0 0 / 0.25);
}

.island {
  position: absolute;
  top: 11px;
  left: 50%;
  width: 92px;
  height: 27px;
  translate: -50% 0;
  border-radius: 20px;
  background: #000;
}

.status {
  position: absolute;
  top: 15px;
  left: 30px;
  right: 24px;
  display: flex;
  justify-content: space-between;
  font: 600 13px/1 Geist, system-ui, sans-serif;
}

.date {
  position: absolute;
  top: 11.5%;
  left: 0;
  right: 0;
  text-align: center;
  font: 500 16px/1 Geist, system-ui, sans-serif;
  color: rgb(255 255 255 / 0.85);
  text-shadow: 0 1px 10px rgb(0 0 0 / 0.3);
}

.actions {
  position: absolute;
  left: 26px;
  right: 26px;
  bottom: 38px;
  display: flex;
  justify-content: space-between;
}

.action {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  background: rgb(0 0 0 / 0.35);
  backdrop-filter: blur(12px);
  font-size: 18px;
}

.home {
  position: absolute;
  bottom: 9px;
  left: 50%;
  width: 118px;
  height: 5px;
  translate: -50% 0;
  border-radius: 3px;
  background: rgb(255 255 255 / 0.9);
}
</style>
