<script setup lang="ts">
import type { ImgAutoParallaxElement, ParallaxState } from 'img-auto-parallax'
import type { Code } from '../code'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/vue/file-input'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/vue/tabs'
import { hasWebGpu, MODEL_PRESETS } from 'img-auto-parallax'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { code } from '../code'
import { activeDownload, changedAttributes, clearDownloads, depthFor, parallaxProps, resetSettings, settings } from '../composables/settings'
import { photos } from '../gallery'
import CodeBlock from './CodeBlock.vue'
import ChoiceControl from './controls/ChoiceControl.vue'
import RangeControl from './controls/RangeControl.vue'
import SwitchControl from './controls/SwitchControl.vue'

interface PlaygroundImage {
  src: string
  alt: string
  name: string
  size?: readonly [number, number]
}

const images = ref<PlaygroundImage[]>([
  photos.blossoms,
  photos['lantern-alley'],
  photos.umbrellas,
  photos['train-window'],
  photos.sheep,
  photos['temple-path'],
  photos['stockholm-metro'],
])
const current = shallowRef<PlaygroundImage>(images.value[0]!)

// ---- uploads --------------------------------------------------------------------

const files = ref<File[]>([])
function onFiles(next: File[]): void {
  files.value = next
  const file = next.at(-1)
  if (!file)
    return
  const src = URL.createObjectURL(file)
  const probe = new Image()
  probe.onload = () => {
    const image: PlaygroundImage = {
      src,
      alt: file.name,
      name: file.name,
      size: [probe.naturalWidth, probe.naturalHeight],
    }
    images.value = [image, ...images.value]
    current.value = image
  }
  probe.src = src
}

// ---- element state ----------------------------------------------------------------

const subject = ref<ImgAutoParallaxElement>()
const state = ref<ParallaxState>('static')
let observer: MutationObserver | undefined
onMounted(() => {
  const element = subject.value
  if (!element)
    return
  const update = (): void => {
    state.value = element.state
    if (element.state === 'ready')
      clearDownloads()
  }
  observer = new MutationObserver(update)
  observer.observe(element, {
    attributes: true,
    attributeFilter: ['data-state'],
  })
  update()
})
onBeforeUnmount(() => observer?.disconnect())

// The manual trigger, demonstrated: steer the image from the scroll position.
function onScroll(): void {
  const element = subject.value
  if (settings.trigger !== 'manual' || !element)
    return
  const rect = element.getBoundingClientRect()
  const progress = (rect.top + rect.height / 2) / innerHeight
  element.setPointer(0, Math.max(-1, Math.min(1, (progress - 0.5) * 2)))
}
onMounted(() => addEventListener('scroll', onScroll, { passive: true }))
onBeforeUnmount(() => removeEventListener('scroll', onScroll))

const downloadPercent = computed(() => {
  const download = activeDownload.value
  return download?.total
    ? Math.round((download.loaded / download.total) * 100)
    : undefined
})

// ---- options ------------------------------------------------------------------------

const modelOptions = (Object.keys(MODEL_PRESETS) as (keyof typeof MODEL_PRESETS)[]).map(name => ({
  value: name,
  label: name,
  title: `${MODEL_PRESETS[name].label} · ${Math.round((MODEL_PRESETS[name].bytes ?? 0) / 1e6)} MB`,
}))
/** Uploads have no precompiled map, so they still use the model. */
const usingPrecompiled = computed(() => settings.precompiled && !!depthFor(current.value.src))

/** Known once mounted: the prerendered page cannot tell, so it starts out hopeful. */
const webGpu = ref(true)
onMounted(() => (webGpu.value = hasWebGpu()))

const statusLabel = computed(() => {
  if (!webGpu.value)
    return 'no webgpu · plain <img>'
  const precompiled = usingPrecompiled.value
  switch (state.value) {
    case 'ready': return precompiled ? 'precompiled depth · on your gpu' : 'running on your gpu'
    case 'loading': return precompiled ? 'loading depth map' : 'loading model'
    case 'unsupported':
    case 'error': return 'depth unavailable · static'
    default: return settings.disabled ? 'disabled · plain <img>' : 'waiting'
  }
})

const modelNote = computed(() => {
  const spec = MODEL_PRESETS[settings.model]
  const size = `${Math.round((spec.bytes ?? 0) / 1e6)} MB`
  return `${spec.label} · ${size} · ${typeof spec.url === 'string'
    ? 'on demand'
    : 'bundled'}`
})
// Short labels so six segments fit; the full value is in the tooltip.
const triggerOptions = ([
  ['auto', 'auto', 'gyro on touch devices, self-hover elsewhere'],
  ['self-hover', 'self', 'self-hover: the pointer over each image'],
  ['page-hover', 'page', 'page-hover: the pointer anywhere on the page'],
  ['gyro', 'gyro', 'device tilt'],
  ['both', 'both', 'self-hover and gyro'],
  ['manual', 'manual', 'only setPointer()'],
] as const).map(([value, label, title]) => ({ value, label, title }))
const idleOptions = [
  { value: 'none' as const, label: 'none' },
  { value: 'sway' as const, label: 'sway' },
]
const resolutionOptions = [266, 392, 518, 770].map(value => ({
  value,
  label: String(value),
}))
const plain = { maximumFractionDigits: 3 }

// ---- snippets -------------------------------------------------------------------------

const sourceFiles = [
  { value: 'html', filename: 'index.html' },
  { value: 'vue', filename: 'App.vue' },
  { value: 'react', filename: 'App.tsx' },
  { value: 'js', filename: 'main.ts' },
] as const
type Format = (typeof sourceFiles)[number]['value']

/** The element's attributes, in order: [name, value] (value `true` for boolean attributes). */
const attributes = computed(() => {
  const image = current.value
  const list: [string, string | true][] = [
    ['src', image.name],
    ['alt', image.alt],
  ]
  if (usingPrecompiled.value)
    list.push(['src-depth', `${image.name.replace(/\.[^.]+$/, '')}.depth.png`])
  return [
    ...list,
    ...changedAttributes.value,
  ]
})

/** Every snippet is highlighted at build time; here we only pick lines and fill values. */
const snippets = computed<Record<Format, Code>>(() => {
  const size = current.value.size
  const attrLines = (format: Exclude<Format, 'js'>): Code[] => {
    const lines = attributes.value.map(([name, value]) => code(`attr.${format}.${name}`, {
      value: value === true
        ? ''
        : value,
    }))
    if (size)
      lines.splice(2, 0, code(`attr.${format}.size`, { width: size[0], height: size[1] }))
    return lines
  }
  // JS strings are single-quoted: escape quotes in values like alt text.
  const props = attributes.value.map(([name, value]) => code(`prop.${name}`, {
    value: value === true
      ? ''
      : value.replace(/'/g, '\\\''),
  }))
  return {
    html: code('playground.html', {}, {
      attrs: attrLines('html'),
    }),
    vue: code('playground.vue', {}, {
      attrs: attrLines('vue'),
    }),
    react: code('playground.react', {}, {
      attrs: attrLines('react'),
    }),
    js: code('playground.js', {}, { props }),
  }
})

const columns = [
  { id: 'model', title: 'model', hint: 'pick a network' },
  { id: 'motion', title: 'motion', hint: 'how it moves' },
  { id: 'look', title: 'look', hint: 'what it shows' },
] as const

function columnBorders(index: number): string[] {
  return [
    index > 0
      ? 'border-t md:border-t-0 md:border-l'
      : '',
  ]
}
</script>

<template>
  <!-- code + result -->
  <div class="panel grid lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
    <Tabs default-value="html" class="border-b border-[var(--line)] flex flex-col min-w-0 lg:border-r lg:border-b-0">
      <TabsList aria-label="Snippet" class="border-b border-[var(--line)] h-10">
        <TabsTab
          v-for="file in sourceFiles"
          :key="file.value"
          :value="file.value"
          class="px-3.5 border-r border-[var(--line)] h-full data-[selected]:bg-[var(--fill)]"
        >
          {{ file.filename }}
        </TabsTab>
        <TabsIndicator />
      </TabsList>
      <TabsPanel v-for="file in sourceFiles" :key="file.value" :value="file.value" class="flex-1">
        <CodeBlock bare line-numbers :code="snippets[file.value]" />
      </TabsPanel>
      <div class="mt-auto px-3 py-2.5 border-t border-[var(--line)] flex flex-wrap gap-x-3 gap-y-1 items-center">
        <span class="label">decode</span><span class="label">→</span>
        <span class="label">estimate depth</span><span class="label">→</span>
        <span class="label">march layers</span>
      </div>
    </Tabs>

    <div class="flex flex-col min-w-0">
      <div class="panel-head">
        <span class="text-[var(--text)]">result</span>
        <span class="flex gap-2 items-center">
          <span class="rounded-full h-1.5 w-1.5" :class="state === 'ready' ? 'bg-[#00ca52]' : state === 'loading' ? 'bg-[#f5a524] animate-pulse' : 'bg-[var(--faint)]'" />
          {{ statusLabel }}
        </span>
      </div>
      <div class="p-4 bg-[var(--bg-raised)] flex-1 grid place-items-center">
        <img-auto-parallax
          ref="subject"
          v-bind="parallaxProps"
          :src="current.src"
          :src-depth="settings.precompiled ? depthFor(current.src) : undefined"
          :alt="current.alt"
          :width="current.size?.[0]"
          :height="current.size?.[1]"
          style="width: 100%; height: clamp(280px, 42vw, 440px); object-fit: contain; background: transparent"
        />
      </div>
      <div class="panel-head py-2.5 border-t border-[var(--line)] border-b-0 gap-3 min-h-0">
        <template v-if="activeDownload">
          <span class="truncate">{{ activeDownload.label }}</span>
          <span class="ml-auto flex shrink-0 gap-2 items-center">
            <span class="bg-[var(--line)] h-px w-24 relative">
              <span class="bg-[var(--strong)] transition-all inset-y-0 left-0 absolute" :style="{ width: `${downloadPercent ?? 30}%` }" />
            </span>
            <span class="tabular-nums">{{ downloadPercent ?? '…' }}%</span>
          </span>
        </template>
        <template v-else>
          <span>{{ settings.trigger === 'manual' ? 'scroll the page to steer' : settings.trigger === 'page-hover' ? 'move anywhere on the page' : 'hover the image' }}</span>
          <span class="ml-auto">{{ current.name }}</span>
        </template>
      </div>
      <!-- images: under the result, so the controls get the full width -->
      <div class="px-3 py-3 border-t border-[var(--line)] flex gap-1.5 items-center overflow-x-auto">
        <FileInput :value="files" accept="image/*" @value-change="onFiles">
          <FileInputTrigger
            class="muted border border-[var(--line)] rounded-md border-dashed bg-transparent shrink-0 grid h-12 w-12 cursor-pointer transition place-items-center hover:text-[var(--text)]"
            aria-label="Upload an image"
            title="Upload an image (or drop one anywhere)"
          >
            <span class="i-ph-plus" />
          </FileInputTrigger>
          <FileInputDropzone
            target="document"
            class="bg-[color-mix(in_oklab,var(--bg)_75%,transparent)] hidden inset-0 place-items-center fixed z-50 backdrop-blur-sm data-[dragging]:grid"
          >
            <div class="text-sm font-mono px-14 py-10 border border-[var(--strong)] rounded-[var(--radius)] border-dashed bg-[var(--bg)] gap-2 grid place-items-center">
              <span class="i-ph-image-square text-3xl" />
              drop to try your image
            </div>
          </FileInputDropzone>
        </FileInput>
        <button
          v-for="image in images"
          :key="image.src"
          type="button"
          class="p-0 border rounded-md shrink-0 h-12 w-12 transition overflow-hidden"
          :class="image === current ? 'border-[var(--strong)]' : 'border-[var(--line)] opacity-60 hover:opacity-100'"
          :aria-pressed="image === current"
          :aria-label="`Use ${image.name}`"
          :title="image.name"
          @click="current = image"
        >
          <img :src="image.src" alt="" class="h-full w-full object-cover">
        </button>
      </div>
    </div>
  </div>

  <!-- controls -->
  <form class="panel mt-4 grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)]" @submit.prevent>
    <section
      v-for="(column, index) in columns"
      :key="column.id"
      class="border-[var(--line)] flex flex-col min-w-0"
      :class="columnBorders(index)"
    >
      <div class="font-mono px-3 py-2.5 border-b border-[var(--line)]">
        <div class="text-[11px] text-[var(--text)]">
          {{ column.title }}
        </div>
        <div class="muted text-[10px]">
          {{ column.hint }}
        </div>
      </div>

      <div class="p-3.5 gap-4 grid content-start">
        <template v-if="column.id === 'model'">
          <SwitchControl v-model="settings.precompiled" label="use precompiled depth map" hint="src-depth, made at build time" />
          <div class="gap-4 grid transition-opacity" :class="usingPrecompiled ? 'opacity-40' : ''">
            <ChoiceControl v-model="settings.model" label="model" :options="modelOptions" />
            <p class="muted text-[10.5px] font-mono m-0 -mt-2">
              {{ usingPrecompiled ? 'not used: the map was made with depth-anything at 518' : modelNote }}
            </p>
            <ChoiceControl v-model="settings.resolution" label="resolution" :options="resolutionOptions" />
          </div>
          <SwitchControl v-model="settings.depthView" label="show depth map" hint="view=&quot;depth&quot;" />
        </template>

        <template v-else-if="column.id === 'motion'">
          <RangeControl v-model="settings.strength" label="strength" :min="0" :max="0.15" :step="0.005" :format="plain" />
          <RangeControl v-model="settings.smoothing" label="smoothing" :min="0" :max="800" :step="10" :format="{ style: 'unit', unit: 'millisecond', unitDisplay: 'narrow' }" />
          <ChoiceControl v-model="settings.trigger" label="trigger" :options="triggerOptions" />
          <ChoiceControl v-model="settings.idle" label="idle" :options="idleOptions" />
          <SwitchControl v-model="settings.invert" label="invert" />
        </template>

        <template v-else-if="column.id === 'look'">
          <RangeControl v-model="settings.focusDepth" label="focus-depth" :min="0" :max="1" :step="0.01" :format="plain" />
          <RangeControl v-model="settings.defocus" label="defocus" :min="0" :max="1" :step="0.05" :format="(v: number) => v ? v.toFixed(2) : 'off'" />
          <SwitchControl v-model="settings.refocus" label="refocus" hint="sharp when the pointer is away" />
          <SwitchControl v-model="settings.disabled" label="disabled" hint="a plain <img>" />
          <button type="button" class="button text-[11px] font-mono px-2.5 h-7 w-fit" @click="resetSettings">
            <span class="i-ph-arrow-counter-clockwise" /> reset
          </button>
        </template>
      </div>
    </section>
  </form>
</template>
