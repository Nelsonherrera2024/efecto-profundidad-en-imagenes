<script setup lang="ts">
import type { Photo } from '../gallery'
import type { Slice } from '../slices'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { photos } from '../gallery'
import { COUNT, cut, release, SLICE_NAMES } from '../slices'
import ChoiceControl from './controls/ChoiceControl.vue'
import RangeControl from './controls/RangeControl.vue'
import SwitchControl from './controls/SwitchControl.vue'

// An exploded view of one photo: its depth map cuts it into five slices, from
// foreground to background, spread apart in 3D. Collapsed, they add back up to the photo.

const choices = [
  { value: 'bench', label: 'bench' },
  { value: 'sheep', label: 'sheep' },
  { value: 'tokyo-street', label: 'street' },
  { value: 'living-room', label: 'room' },
] as const satisfies readonly { value: keyof typeof photos, label: string }[]
type Choice = (typeof choices)[number]['value']

const NAMES = SLICE_NAMES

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

const slices = shallowRef<Slice[]>([])
const failed = ref(false)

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
