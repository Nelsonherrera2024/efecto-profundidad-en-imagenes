<script setup lang="ts" generic="T extends string | number">
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/vue/segmented-control'
import { computed } from 'vue'

const props = defineProps<{
  label: string
  options: readonly { value: T, label: string, title?: string }[]
}>()
const value = defineModel<T>({ required: true })

// Segmented controls work with string values; map numbers through.
const current = computed({
  get: () => String(value.value),
  set: (next: string | null) => {
    const match = props.options.find(option => String(option.value) === next)
    if (match)
      value.value = match.value
  },
})
</script>

<template>
  <div class="gap-1.5 grid">
    <span class="text-[12.5px] font-mono">{{ label }}</span>
    <SegmentedControl v-model:value="current" :aria-label="label">
      <SegmentedControlIndicator />
      <SegmentedControlItem
        v-for="option in options"
        :key="String(option.value)"
        :value="String(option.value)"
        :title="option.title"
      >
        {{ option.label }}
      </SegmentedControlItem>
    </SegmentedControl>
  </div>
</template>
