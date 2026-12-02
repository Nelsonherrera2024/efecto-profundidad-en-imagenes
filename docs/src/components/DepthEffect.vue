<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { code } from '../code'
import { depthFor, pageProps } from '../composables/settings'
import { photos } from '../gallery'
import CodeBlock from './CodeBlock.vue'
import RangeControl from './controls/RangeControl.vue'

// A lock screen whose clock sits between the photo and its own foreground:
// two copies of one image: the top one draws only what is nearer than `cutoff`, the
// bottom one the rest, with the subject filled in, so the two can drift apart.

/** A fern frond in sunlight: the near leaves reach over the clock. */
const photo = photos.fern

const cutoff = ref(0.55)

// Both layers have the same box and input, so the pointer anywhere on the page (and tilt on phones) moves them together,
// each at its own depth. No focus blur: the plates should stay sharp, like a lock screen.
const layerProps = {
  ...pageProps,
  'trigger': 'hover gyro',
  // Kebab-case, so the prerendered page has the attribute too.
  'trigger-hover-target': 'document',
  'strength': 0.05,
  'focus-blur': 0,
} as const

// ---- a live clock -----------------------------------------------------------------

const now = ref(new Date())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => (timer = setInterval(() => (now.value = new Date()), 10_000)))
onBeforeUnmount(() => clearInterval(timer))
const time = computed(() => now.value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: false }))
const date = computed(() => now.value.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))

const snippet = computed(() => code('lock-screen', { cutoff: cutoff.value, time: time.value }))
</script>

<template>
  <div class="gap-12 grid items-start lg:gap-16 lg:grid-cols-[auto_minmax(0,1fr)]">
    <!-- the phone -->
    <div class="mx-auto gap-6 grid justify-items-center">
      <div class="phone">
        <div class="screen" data-no-zoom>
          <img-auto-parallax
            v-bind="layerProps"
            layer="background"
            :cutoff="cutoff"
            :src="photo.src"
            :src-depth="depthFor(photo.src)"
            :alt="photo.alt"
            class="layer"
          />
          <time class="clock" aria-hidden="true">{{ time }}</time>
          <img-auto-parallax
            v-bind="layerProps"
            layer="foreground"
            :cutoff="cutoff"
            :src="photo.src"
            :src-depth="depthFor(photo.src)"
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
        <li><span class="label label-strong mr-2">01</span>Render the photo with <code>layer="background"</code>. This draws everything behind <code>cutoff</code>, fills in the area behind the subject, and moves as a background layer.</li>
        <li><span class="label label-strong mr-2">02</span>Place your content, such as the clock, on top of the background layer.</li>
        <li><span class="label label-strong mr-2">03</span>Render the same photo again with <code>layer="foreground"</code>. Only pixels closer than <code>cutoff</code> are drawn, so the subject overlaps the clock and shifts over the background as you move. To keep the bottom layer moving in lockstep with the foreground instead, use <code>layer="flat"</code> on the bottom image.</li>
      </ol>
      <CodeBlock filename="lock-screen.html" line-numbers :code="snippet" />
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
  /* The page's serif (font-serif); it ships in one weight, so no faux bold. */
  font: 400 150px/1 var(--serif);
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: rgb(255 255 255 / 0.7);
  mix-blend-mode: luminosity;
  /* A crisp white outline around the slightly translucent fill. */
  -webkit-text-stroke: 1px rgb(255 255 255 / 0.8);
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
