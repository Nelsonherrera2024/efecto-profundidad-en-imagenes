<script setup lang="ts">
import type { Code } from '../code'
import { computed, ref } from 'vue'
import { preStyle } from '../code'

const props = defineProps<{
  /** A compiled snippet: highlighted at build time, see src/code/templates.ts. */
  code: Code
  /** Shown in a header bar, like an editor tab. */
  filename?: string
  lineNumbers?: boolean
  /** No border or radius, for embedding inside another panel. */
  bare?: boolean
}>()

const html = computed(() => props.code.html.map(line => `<span class="line">${line}</span>`).join('\n'))

const copied = ref(false)
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.code.text.join('\n'))
    copied.value = true
    setTimeout(() => (copied.value = false), 1400)
  }
  catch {}
}
</script>

<template>
  <div class="code group min-w-0 relative" :class="bare ? '' : 'panel'" :data-lines="lineNumbers ? '' : undefined">
    <div v-if="filename" class="panel-head">
      <span class="text-[var(--text)]">{{ filename }}</span>
    </div>
    <button
      type="button"
      class="copy-btn"
      :class="filename ? 'top-[46px]' : 'top-2.5'"
      :aria-label="copied ? 'Copied' : 'Copy code'"
      @click="copy"
    >
      <span :class="copied ? 'i-ph-check' : 'i-ph-copy'" />
    </button>
    <pre class="shiki shiki-themes vitesse-light vitesse-dark" :style="preStyle"><code v-html="html" /></pre>
  </div>
</template>
