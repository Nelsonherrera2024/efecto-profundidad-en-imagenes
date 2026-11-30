<script setup lang="ts">
import type { CodeLang } from '../composables/highlight'
import { ref, watchEffect } from 'vue'
import { highlight } from '../composables/highlight'

const props = defineProps<{
  code: string
  lang: CodeLang
  /** Shown in a header bar, like an editor tab. */
  filename?: string
  lineNumbers?: boolean
  /** No border or radius, for embedding inside another panel. */
  bare?: boolean
}>()

const html = ref('')
watchEffect(async () => {
  const { code, lang } = props
  const result = await highlight(code, lang)
  if (code === props.code)
    html.value = result
})

const copied = ref(false)
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.code)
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
    <div v-if="html" v-html="html" />
    <pre v-else class="shiki"><code>{{ code }}</code></pre>
  </div>
</template>
