<script setup lang="ts">
import type { GyroPermission } from 'img-auto-parallax'
import { getGyroPermission, onGyroPermissionChange, prefersGyro, requestGyroPermission } from 'img-auto-parallax'
import { onBeforeUnmount, onMounted, ref } from 'vue'

// On touch devices whose browser asks before sharing motion (iOS Safari), offer
// a tap to turn tilt on. Hidden everywhere else, and once answered.
const status = ref<GyroPermission>('unavailable')
const touch = ref(false)

let stop: (() => void) | undefined
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  // Wait briefly: where no prompt is needed, the first readings arrive within
  // moments and the banner never flashes.
  timer = setTimeout(() => {
    touch.value = prefersGyro()
    status.value = getGyroPermission()
  }, 600)
  // Hides itself if readings start arriving without a prompt (e.g. Chrome on Android).
  stop = onGyroPermissionChange(next => (status.value = next))
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  stop?.()
})

async function grant(): Promise<void> {
  status.value = await requestGyroPermission()
}
</script>

<template>
  <div
    v-if="touch && (status === 'prompt' || status === 'denied')"
    class="text-[13px] mb-3 px-3 py-2.5 border border-[var(--line)] rounded-[var(--radius)] bg-[var(--fill)] flex gap-3 items-center"
    role="status"
  >
    <span class="i-ph-device-rotate text-lg shrink-0" />
    <span v-if="status === 'prompt'" class="flex-1">Tilt your phone to steer the images. Your browser requires permission first.</span>
    <span v-else class="muted flex-1">Motion access was denied. Scroll to explore the photos, or allow Motion &amp; Orientation in your browser settings to use tilt.</span>
    <button v-if="status === 'prompt'" type="button" class="button text-[13px] px-3 shrink-0 h-8" @click="grant">
      Grant
    </button>
  </div>
</template>
