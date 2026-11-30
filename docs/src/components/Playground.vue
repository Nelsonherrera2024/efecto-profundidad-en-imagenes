<script setup lang="ts">
import type { ImgAutoParallaxElement, ParallaxState } from 'img-auto-parallax'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/vue/file-input'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/vue/tabs'
import { MODEL_PRESETS } from 'img-auto-parallax'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { activeDownload, changedAttributes, parallaxProps, resetSettings, settings } from '../composables/settings'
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
  {
    src: '/images/fox.jpg',
    alt: 'A red fox sitting in the grass',
    name: 'fox.jpg',
    size: [1600, 1067],
  },
  {
    src: '/images/forest.jpg',
    alt: 'A dirt path through a foggy redwood forest',
    name: 'forest.jpg',
    size: [1600, 1017],
  },
  {
    src: '/images/alley.jpg',
    alt: 'A narrow alleyway in a Japanese city at night',
    name: 'alley.jpg',
    size: [1200, 1800],
  },
  {
    src: '/images/cabin.jpg',
    alt: 'A living room with a blue couch and potted plants',
    name: 'cabin.jpg',
    size: [1600, 1067],
  },
  {
    src: '/images/lake.jpg',
    alt: 'Snow-covered mountains reflected in a clear lake',
    name: 'lake.jpg',
    size: [1200, 1800],
  },
  {
    src: '/images/fox-close.jpg',
    alt: 'A close up of a fox\'s face',
    name: 'fox-close.jpg',
    size: [1600, 1066],
  },
  {
    src: '/images/orchid.jpg',
    alt: 'A close up of an orchid with a blurry background',
    name: 'orchid.jpg',
    size: [1600, 901],
  },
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
  }
  observer = new MutationObserver(update)
  observer.observe(element, {
    attributes: true,
    attributeFilter: ['data-state'],
  })
  update()
})
onBeforeUnmount(() => observer?.disconnect())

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

const attrLines = computed(() => {
  const image = current.value
  const lines = [`src="${image.name}"`, `alt="${image.alt.replace(/"/g, '&quot;')}"`]
  if (image.size)
    lines.push(`width="${image.size[0]}" height="${image.size[1]}"`)
  for (const [name, value] of changedAttributes.value) {
    lines.push(value === true
      ? name
      : `${name}="${value}"`)
  }
  return lines
})

const sourceFiles = [
  { value: 'html', filename: 'index.html', lang: 'html' },
  { value: 'vue', filename: 'App.vue', lang: 'vue' },
  { value: 'react', filename: 'App.tsx', lang: 'tsx' },
  { value: 'js', filename: 'main.ts', lang: 'ts' },
] as const

const snippets = computed<Record<(typeof sourceFiles)[number]['value'], string>>(() => {
  const element = `<img-auto-parallax\n  ${attrLines.value.join('\n  ')}\n/>`
  const indent = (text: string, by: string): string => text.split('\n').map(line => by + line).join('\n')
  const scriptClose = '</scr' + 'ipt>'
  return {
    html: `<script type="module">\n  import 'img-auto-parallax/define'\n${scriptClose}\n\n${element.replace('/>', '></img-auto-parallax>')}`,
    vue: `<script setup lang="ts">\nimport 'img-auto-parallax/define'\n${scriptClose}\n\n<template>\n${indent(element, '  ')}\n</template>`,
    react: `import 'img-auto-parallax/define'\n\nexport function Photo() {\n  return (\n${indent(element, '    ')}\n  )\n}`,
    js: [
      `import { defineImgAutoParallax } from 'img-auto-parallax'`,
      ``,
      `defineImgAutoParallax()`,
      ``,
      `const image = document.createElement('img-auto-parallax')`,
      `image.src = '${current.value.name}'`,
      `image.alt = '${current.value.alt.replace(/'/g, '\\\'')}'`,
      ...changedAttributes.value.map(([name, value]) => {
        const prop = name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())
        const literal = value === true
          ? 'true'
          : Number.isNaN(Number(value))
            ? `'${value}'`
            : value
        return `image.${prop} = ${literal}`
      }),
      `document.body.append(image)`,
    ].join('\n'),
  }
})

const columns = [
  { id: 'model', title: 'model', hint: 'pick a network' },
  { id: 'motion', title: 'motion', hint: 'how it moves' },
  { id: 'look', title: 'look', hint: 'what it shows' },
  { id: 'image', title: 'image', hint: 'try your own' },
] as const

function columnBorders(index: number): string[] {
  return [
    index > 0
      ? 'border-t sm:border-t-0'
      : '',
    index % 2 === 1
      ? 'sm:border-l'
      : '',
    index >= 2
      ? 'sm:border-t lg:border-t-0'
      : '',
    index === 2
      ? 'lg:border-l'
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
        <CodeBlock bare line-numbers :code="snippets[file.value]" :lang="file.lang" />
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
          {{ state }}
        </span>
      </div>
      <div class="p-4 bg-[var(--bg-raised)] flex-1 grid place-items-center">
        <img-auto-parallax
          ref="subject"
          v-bind="parallaxProps"
          :src="current.src"
          :alt="current.alt"
          :width="current.size?.[0]"
          :height="current.size?.[1]"
          style="width: 100%; height: clamp(280px, 42vw, 440px); object-fit: contain; background: transparent"
        />
      </div>
      <div class="panel-head py-2.5 border-t border-b-0 gap-3 min-h-0">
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
    </div>
  </div>

  <!-- controls -->
  <form class="panel mt-4 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.85fr)] sm:grid-cols-2" @submit.prevent>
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
          <ChoiceControl v-model="settings.model" label="model" :options="modelOptions" />
          <p class="muted text-[10.5px] font-mono m-0 -mt-2">
            {{ modelNote }}
          </p>
          <ChoiceControl v-model="settings.resolution" label="resolution" :options="resolutionOptions" />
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

        <template v-else>
          <div class="gap-1.5 grid grid-cols-4">
            <FileInput :value="files" accept="image/*" @value-change="onFiles">
              <FileInputTrigger
                class="muted border border-[var(--line)] rounded-md border-dashed bg-transparent grid aspect-square cursor-pointer transition place-items-center hover:text-[var(--text)]"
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
              class="p-0 border rounded-md aspect-square transition overflow-hidden"
              :class="image === current ? 'border-[var(--strong)]' : 'border-[var(--line)] opacity-60 hover:opacity-100'"
              :aria-pressed="image === current"
              :aria-label="`Use ${image.name}`"
              :title="image.name"
              @click="current = image"
            >
              <img :src="image.src" alt="" class="h-full w-full object-cover">
            </button>
          </div>
          <p class="muted text-[10.5px] font-mono m-0">
            or drop an image anywhere on the page
          </p>
        </template>
      </div>
    </section>
  </form>
</template>
