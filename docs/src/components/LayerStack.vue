<script setup lang="ts">
import type { Photo } from '../gallery'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { depthFor } from '../composables/settings'
import { photos } from '../gallery'
import ChoiceControl from './controls/ChoiceControl.vue'
import RangeControl from './controls/RangeControl.vue'
import SwitchControl from './controls/SwitchControl.vue'

// An exploded view of one photo: its depth map cuts it into five slices, from
// foreground to background, spread apart in 3D. Collapsed, they add back up to the photo.

const COUNT = 5
/** Long side of each slice in px: plenty for a figure, cheap to cut on the CPU. */
const MAX_SIDE = 960
/** Soft edge between neighbouring slices, in depth units. */
const FEATHER = 0.012
/** Thinnest slice, in depth units. */
const MIN_GAP = 0.08

const choices = [
  { value: 'bench', label: 'bench' },
  { value: 'sheep', label: 'sheep' },
  { value: 'tokyo-street', label: 'street' },
  { value: 'living-room', label: 'room' },
] as const satisfies readonly { value: keyof typeof photos, label: string }[]
type Choice = (typeof choices)[number]['value']

const NAMES = [
  'foreground',
  'near',
  'middle',
  'far',
  'background',
] as const

const choice = ref<Choice>('bench')
const photo = computed<Photo>(() => photos[choice.value])
const ratio = computed(() => photo.value.size[0] / photo.value.size[1])

/** 0 = the flat photo, 1 = fully exploded. */
const expand = ref(0)
/** Fill each slice where nearer ones covered it, as the shader does for revealed background. */
const fill = ref(true)
/** The slice under the pointer in the list, or none. */
const active = ref<number>()
/** Pointer tilt on top of the resting angle, in −1…1: where the pointer is on the page, from the figure's centre. */
const tilt = ref({ x: 0, y: 0 })

interface Slice {
  /** Only the slice's own pixels. */
  url: string
  /** The same, with the gap the nearer slices leave filled in (as the shader does). */
  filled: string
  /** Depth range of the slice, 0 = far, 1 = near. */
  range: [number, number]
}
const slices = shallowRef<Slice[]>([])
const failed = ref(false)

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

function pixels(image: HTMLImageElement, width: number, height: number): ImageData {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Push-pull fill: wherever `weight` is below 1, blend in the colour of the nearest
 * real pixels from a pyramid of weighted averages. `rgb` is filled in place.
 */
function pushPull(rgb: Float32Array, weight: Float32Array, width: number, height: number): void {
  if (width === 1 && height === 1)
    return
  const w2 = Math.ceil(width / 2)
  const h2 = Math.ceil(height / 2)
  const coarse = new Float32Array(w2 * h2 * 3)
  const coarseWeight = new Float32Array(w2 * h2)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const w = weight[i]!
      if (w <= 0)
        continue
      const j = (y >> 1) * w2 + (x >> 1)
      coarse[j * 3]! += rgb[i * 3]! * w
      coarse[j * 3 + 1]! += rgb[i * 3 + 1]! * w
      coarse[j * 3 + 2]! += rgb[i * 3 + 2]! * w
      coarseWeight[j]! += w
    }
  }
  for (let j = 0; j < w2 * h2; j++) {
    const w = coarseWeight[j]!
    if (w > 0) {
      coarse[j * 3]! /= w
      coarse[j * 3 + 1]! /= w
      coarse[j * 3 + 2]! /= w
      coarseWeight[j] = Math.min(1, w)
    }
  }
  pushPull(coarse, coarseWeight, w2, h2)
  // Pull: bilinear from the (now filled) coarser level into the gaps.
  for (let y = 0; y < height; y++) {
    const fy = Math.min(h2 - 1, Math.max(0, (y + 0.5) / 2 - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(h2 - 1, y0 + 1)
    const ty = fy - y0
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const w = weight[i]!
      if (w >= 1)
        continue
      const fx = Math.min(w2 - 1, Math.max(0, (x + 0.5) / 2 - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(w2 - 1, x0 + 1)
      const tx = fx - x0
      for (let c = 0; c < 3; c++) {
        const top = coarse[(y0 * w2 + x0) * 3 + c]! * (1 - tx) + coarse[(y0 * w2 + x1) * 3 + c]! * tx
        const bottom = coarse[(y1 * w2 + x0) * 3 + c]! * (1 - tx) + coarse[(y1 * w2 + x1) * 3 + c]! * tx
        rgb[i * 3 + c] = rgb[i * 3 + c]! * w + (top * (1 - ty) + bottom * ty) * (1 - w)
      }
    }
  }
}

async function encode(canvas: HTMLCanvasElement, data: ImageData): Promise<string> {
  canvas.getContext('2d')!.putImageData(data, 0, 0)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.9))
  return blob
    ? URL.createObjectURL(blob)
    : canvas.toDataURL()
}

/** Cut a photo into COUNT slices by depth, nearest first. */
async function cut(target: Photo): Promise<Slice[]> {
  const [image, depth] = await Promise.all([
    load(target.src),
    load(depthFor(target.src)!),
  ])
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.round(image.naturalWidth * scale)
  const height = Math.round(image.naturalHeight * scale)
  const color = pixels(image, width, height).data
  const near = pixels(depth, width, height).data
  const total = width * height

  // Boundaries halfway between equal area and equal depth, at least MIN_GAP apart:
  // equal area alone collapses where a flat sky piles up at one depth.
  const histogram = new Uint32Array(256)
  for (let i = 0; i < total; i++)
    histogram[near[i * 4]!]!++
  const quantiles: number[] = []
  let sum = 0
  for (let level = 0; level < 256 && quantiles.length < COUNT - 1; level++) {
    sum += histogram[level]!
    while (quantiles.length < COUNT - 1 && sum >= (total * (quantiles.length + 1)) / COUNT)
      quantiles.push((level + 1) / 256)
  }
  while (quantiles.length < COUNT - 1)
    quantiles.push(1)
  const edges = [0]
  for (let k = 1; k < COUNT; k++) {
    const blended = (quantiles[k - 1]! + k / COUNT) / 2
    edges.push(Math.min(1 - (COUNT - k) * MIN_GAP, Math.max(edges[k - 1]! + MIN_GAP, blended)))
  }
  edges.push(1)

  // Weights rise at a slice's lower edge and fall at its upper one, so neighbours sum to 1.
  const rise = (edge: number, d: number): number => edge <= 0
    ? 1
    : edge >= 1
      ? 0
      : smoothstep(edge - FEATHER, edge + FEATHER, d)
  const out: Slice[] = []
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  for (let slice = COUNT - 1; slice >= 0; slice--) {
    const low = edges[slice]!
    const high = edges[slice + 1]!
    const own = new ImageData(width, height)
    const filled = new ImageData(width, height)
    // Fill sources: the slice's own pixels, minus a margin below its upper edge,
    // where colours still mix in the nearer subject.
    const rgb = new Float32Array(total * 3)
    const weight = new Float32Array(total)
    const covered = new Float32Array(total)
    for (let i = 0; i < total; i++) {
      const d = near[i * 4]! / 255
      const alpha = rise(low, d) - rise(high, d)
      covered[i] = rise(high, d)
      const o = i * 4
      rgb[i * 3] = color[o]!
      rgb[i * 3 + 1] = color[o + 1]!
      rgb[i * 3 + 2] = color[o + 2]!
      weight[i] = high >= 1
        ? alpha
        : alpha * (1 - smoothstep(high - 0.06, high - 0.02, d))
      if (alpha <= 0)
        continue
      own.data[o] = color[o]!
      own.data[o + 1] = color[o + 1]!
      own.data[o + 2] = color[o + 2]!
      own.data[o + 3] = Math.round(alpha * 255)
    }
    pushPull(rgb, weight, width, height)
    for (let i = 0; i < total; i++) {
      // Own pixels as they are, the gap behind nearer slices from the fill.
      const o = i * 4
      const alpha = own.data[o + 3]! / 255
      const gap = covered[i]!
      const sum = alpha + gap
      if (sum <= 0)
        continue
      for (let c = 0; c < 3; c++)
        filled.data[o + c] = (color[o + c]! * alpha + rgb[i * 3 + c]! * gap) / sum
      filled.data[o + 3] = Math.round(Math.min(1, sum) * 255)
    }
    out.push({
      url: await encode(canvas, own),
      filled: await encode(canvas, filled),
      range: [low, high],
    })
  }
  return out
}

function release(list: Slice[]): void {
  for (const slice of list) {
    for (const url of [slice.url, slice.filled]) {
      if (url.startsWith('blob:'))
        URL.revokeObjectURL(url)
    }
  }
}

let token = 0
async function update(): Promise<void> {
  const current = ++token
  failed.value = false
  try {
    const next = await cut(photo.value)
    if (current !== token)
      return release(next)
    release(slices.value)
    slices.value = next
  }
  catch {
    if (current === token)
      failed.value = true
  }
}

// ---- cut lazily, and explode once on first sight ---------------------------------

const root = ref<HTMLElement>()
const scene = ref<HTMLElement>()
let observer: IntersectionObserver | undefined
let started = false
/** Only follow the pointer while the figure is on screen. */
let visible = false
let visibility: IntersectionObserver | undefined
let frame = 0

function explode(): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    expand.value = 1
    return
  }
  const start = performance.now()
  const step = (now: number): void => {
    const t = Math.min(1, (now - start) / 1400)
    expand.value = 1 - (1 - t) ** 3
    if (t < 1)
      frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

onMounted(() => {
  observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting)
      return
    if (!started) {
      started = true
      update().then(() => setTimeout(explode, 400))
    }
    observer?.disconnect()
  }, { rootMargin: '200px 0px', threshold: 0 })
  observer.observe(root.value!)
  visibility = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting
  })
  visibility.observe(scene.value!)
  addEventListener('pointermove', onPointer, { passive: true })
  document.addEventListener('pointerout', onPointerOut)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  visibility?.disconnect()
  removeEventListener('pointermove', onPointer)
  document.removeEventListener('pointerout', onPointerOut)
  cancelAnimationFrame(frame)
  token++
  release(slices.value)
})
watch(choice, () => started && update())

// ---- the 3D stage ------------------------------------------------------------------

/** Anywhere on the page: half a viewport from the figure's centre is a full turn. */
function onPointer(event: PointerEvent): void {
  if (!visible || event.pointerType === 'touch')
    return
  const box = scene.value!.getBoundingClientRect()
  const clamp = (value: number): number => Math.min(1, Math.max(-1, value))
  tilt.value = {
    x: clamp((event.clientX - (box.left + box.width / 2)) / (innerWidth / 2)),
    y: clamp((event.clientY - (box.top + box.height / 2)) / (innerHeight / 2)),
  }
}

/** Back to the resting angle when the pointer leaves the window. */
function onPointerOut(event: PointerEvent): void {
  if (!event.relatedTarget)
    tilt.value = { x: 0, y: 0 }
}

/** The view the whole stack turns to: flat when collapsed, turned aside when exploded. */
const view = computed(() => {
  const e = expand.value
  // Never past face-on, so the nearest slice stays in front (paint order is fixed).
  const rotateY = (-42 + tilt.value.x * 24) * e
  const rotateX = (10 - tilt.value.y * 18) * e
  return `scale(${1 - 0.3 * e}) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`
})

/**
 * Each slice is projected on its own, with the same view, then pushed along its own depth
 * (as a share of the stage width, so it scales with the figure). Sharing no 3D context,
 * they paint in z-index order: nearest on top, which browsers do not reliably sort for us.
 */
function layerStyle(index: number): Record<string, string> {
  const z = ((COUNT - 1) / 2 - index) * 19 * expand.value
  const dim = active.value !== undefined && active.value !== index
  return {
    transform: `${view.value} translateZ(${z}cqw)`,
    zIndex: String(COUNT - index),
    opacity: dim ? '0.12' : '1',
  }
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`
}
</script>

<template>
  <div ref="root" class="gap-10 grid items-center lg:gap-14 lg:grid-cols-[minmax(0,1fr)_300px]">
    <!-- the exploded photo -->
    <div
      ref="scene"
      class="scene"
      data-no-zoom
      role="img"
      :aria-label="`${photo.alt}, cut by depth into ${COUNT} slices from foreground to background`"
    >
      <div class="stage" :style="{ aspectRatio: String(ratio) }">
        <div
          v-for="(slice, index) in slices"
          :key="slice.url"
          class="slice"
          :class="{ outlined: expand > 0.02, active: active === index }"
          :style="layerStyle(index)"
        >
          <img :src="fill ? slice.filled : slice.url" alt="" draggable="false">
          <span class="tag" :style="{ opacity: Math.min(1, expand * 1.6) }">{{ String(index + 1).padStart(2, '0') }} · {{ NAMES[index] }}</span>
        </div>
        <div v-if="!slices.length" class="placeholder">
          <span class="label">{{ failed ? 'could not cut this photo' : 'cutting…' }}</span>
        </div>
      </div>
    </div>

    <!-- controls and the slices -->
    <div class="gap-6 grid content-start">
      <RangeControl v-model="expand" label="expand" :min="0" :max="1" :step="0.01" :format="{ style: 'percent' }" />
      <ChoiceControl v-model="choice" label="photo" :options="choices" />
      <SwitchControl v-model="fill" label="fill" hint="what the nearer slices covered" />
      <ol class="panel m-0 p-0 list-none" @pointerleave="active = undefined">
        <li
          v-for="(name, index) in NAMES"
          :key="name"
          class="px-3 py-2.5 flex gap-3 cursor-default transition-colors items-center"
          :class="[index ? 'border-t border-[var(--line-faint)]' : '', active === index ? 'bg-[var(--fill-strong)]' : '']"
          @pointerenter="active = index"
          @focusin="active = index"
          @focusout="active = undefined"
        >
          <span class="label" :class="active === index ? 'label-strong' : ''">{{ String(index + 1).padStart(2, '0') }}</span>
          <span class="text-sm flex-1">{{ name }}</span>
          <span v-if="slices[index]" class="text-[11px] text-[var(--faint)] font-mono tabular-nums">
            {{ percent(slices[index].range[0]) }}–{{ percent(slices[index].range[1]) }}
          </span>
        </li>
      </ol>
      <p class="text-sm muted leading-relaxed m-0">
        Each slice holds the pixels within one band of the depth map, nearest first. Where nearer slices covered it, there is no real
        colour, so it is filled from what surrounds the gap. Pull the slider back and they add up to the photo again.
        The shader does the same with many more, thinner layers, and shifts each by how near it is: what you see is
        those layers sliding over each other.
      </p>
    </div>
  </div>
</template>

<style scoped>
.scene {
  container-type: inline-size;
  padding: 4% 0;
  user-select: none;
}

.stage {
  position: relative;
  width: 100%;
  perspective: 1600px;
  perspective-origin: 50% 40%;
}

.slice {
  position: absolute;
  inset: 0;
  border-radius: 6px;
  transition:
    transform 0.35s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.25s ease;
}

.slice img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
}

/* A faint plate behind each slice, so its outline reads in space. */
.slice::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  border: 1px solid transparent;
  background: transparent;
  transition:
    border-color 0.25s ease,
    background 0.25s ease;
  pointer-events: none;
}

.slice.outlined::before {
  border-color: var(--line);
  background: color-mix(in oklab, var(--fill) 35%, transparent);
}

.slice.active::before {
  border-color: var(--strong);
}

.tag {
  position: absolute;
  top: 8px;
  left: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  font: 10px/1.4 var(--mono);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  pointer-events: none;
}

.placeholder {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--fill);
}

@media (prefers-reduced-motion: reduce) {
  .slice {
    transition: none;
  }
}
</style>
