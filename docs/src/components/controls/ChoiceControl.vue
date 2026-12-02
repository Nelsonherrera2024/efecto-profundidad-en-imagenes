<script setup lang="ts" generic="T extends string | number">
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/vue/segmented-control'
import { computed } from 'vue'
import { useHint } from './hint'

const props = defineProps<{
  label: string
  /** Shown on hover or focus of the label. */
  description?: string
  /** Each option's `description` shows on hover or focus of that option. */
  options: readonly { value: T, label: string, description?: string }[]
}>()
const value = defineModel<T>({ required: true })
const hint = useHint()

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
    <button v-if="description" type="button" class="hint-trigger text-[12.5px] font-mono w-fit" v-bind="hint.trigger('label', description)">
      {{ label }}
    </button>
    <span v-else class="text-[12.5px] font-mono">{{ label }}</span>
    <SegmentedControl v-model:value="current" :aria-label="label">
      <SegmentedControlIndicator />
      <SegmentedControlItem
        v-for="option in options"
        :key="String(option.value)"
        :value="String(option.value)"
        v-bind="hint.trigger(String(option.value), option.description)"
      >
        {{ option.label }}
      </SegmentedControlItem>
    </SegmentedControl>
    <template v-if="hint.native()">
      <span v-if="description" :id="hint.id('label')" popover="hint" class="hint">{{ description }}</span>
      <template v-for="option in options" :key="String(option.value)">
        <span v-if="option.description" :id="hint.id(String(option.value))" popover="hint" class="hint">{{ option.description }}</span>
      </template>
    </template>
  </div>
</template>
