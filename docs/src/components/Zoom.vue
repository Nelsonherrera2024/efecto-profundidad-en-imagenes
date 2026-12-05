<script setup lang="ts">
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/vue/dialog'
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

// One full-screen viewer for the whole page: clicking any <img-auto-parallax>
// (outside `[data-no-zoom]`) opens a large copy with the same image and settings.

/** Copied from the clicked image (not its size: the copy fits the viewport, nor its trigger: see below). */
const COPIED = [
  'src',
  'src-depth',
  'alt',
  'model',
  'strength',
  'focus-depth',
  'zoom',
  'focus-blur',
  'focus-blur-on',
  'smoothing',
  'resolution',
  'view',
  'multiplier',
  'idle',
] as const

const open = ref(false)
const attrs = shallowRef<Record<string, string>>({})

function onClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey)
    return
  const target = (event.target as Element | null)?.closest?.('img-auto-parallax')
  if (!target || target.closest('[data-no-zoom], [data-slot="dialog-content"]') || target.hasAttribute('disabled'))
    return
  const next: Record<string, string> = {}
  for (const name of COPIED) {
    const value = target.getAttribute(name)
    if (value !== null)
      next[name] = value
  }
  attrs.value = next
  open.value = true
}

onMounted(() => document.addEventListener('click', onClick))
onBeforeUnmount(() => document.removeEventListener('click', onClick))
</script>

<template>
  <Dialog v-model:open="open">
    <DialogBackdrop class="zoom-backdrop" />
    <DialogContent class="zoom-content">
      <DialogTitle class="sr-only">
        {{ attrs.alt || 'Image' }}
      </DialogTitle>
      <!-- The pointer anywhere in the viewer steers it, including the margin around the photo. -->
      <img-auto-parallax
        v-if="open"
        v-bind="attrs"
        trigger="hover gyro"
        trigger-hover-target="document"
        class="zoom-image"
      />
      <DialogClose class="zoom-close" aria-label="Close">
        <span class="i-ph-x" />
      </DialogClose>
    </DialogContent>
  </Dialog>
</template>

<style>
.zoom-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgb(0 0 0 / 0.86);
  backdrop-filter: blur(8px);
  transition: opacity 0.2s ease;
}

.zoom-content {
  position: fixed;
  inset: 0;
  z-index: 61;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  outline: none;
  transition:
    opacity 0.2s ease,
    scale 0.2s ease;
}

.zoom-backdrop[data-starting-style],
.zoom-backdrop[data-ending-style],
.zoom-content[data-starting-style],
.zoom-content[data-ending-style] {
  opacity: 0;
}

.zoom-content[data-starting-style],
.zoom-content[data-ending-style] {
  scale: 0.97;
}

/* Fill the viewport minus a margin; object-fit keeps the whole photo, at its own ratio. */
.zoom-image {
  position: absolute;
  inset: clamp(16px, 5vmin, 56px);
  width: auto;
  height: auto;
  object-fit: contain;
  background: transparent;
  border-radius: 8px;
}

.zoom-close {
  position: fixed;
  top: 16px;
  right: 16px;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: 999px;
  background: rgb(0 0 0 / 0.5);
  color: #fff;
  cursor: pointer;
}

.zoom-close:hover {
  background: rgb(255 255 255 / 0.15);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
