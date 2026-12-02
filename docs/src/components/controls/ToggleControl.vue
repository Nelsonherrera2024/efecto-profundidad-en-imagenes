<script setup lang="ts" generic="T extends string">
import { Toggle, ToggleGroup } from '@ui-sdk/vue/toggle'
import { useHint } from './hint'

defineProps<{
  label: string
  /** Shown on hover or focus of the label. */
  description?: string
  /** Shown beside the label while nothing is pressed, e.g. the default it falls back to. */
  empty?: string
  /** Each option's `description` shows on hover or focus of that option. */
  options: readonly { value: T, label: string, description?: string }[]
}>()
/** The pressed options; several can be pressed at once. */
const value = defineModel<T[]>({ required: true })
const hint = useHint()
</script>

<template>
  <div class="gap-1.5 grid">
    <div class="flex items-baseline justify-between">
      <button v-if="description" type="button" class="hint-trigger text-[12.5px] font-mono w-fit" v-bind="hint.trigger('label', description)">
        {{ label }}
      </button>
      <span v-else class="text-[12.5px] font-mono">{{ label }}</span>
      <span v-if="empty && !value.length" class="muted text-[11px] font-mono">{{ empty }}</span>
    </div>
    <ToggleGroup v-model:value="value" multiple :aria-label="label" class="toggle-row">
      <Toggle
        v-for="option in options"
        :key="option.value"
        :value="option.value"
        v-bind="hint.trigger(option.value, option.description)"
      >
        {{ option.label }}
      </Toggle>
    </ToggleGroup>
    <template v-if="hint.native()">
      <span v-if="description" :id="hint.id('label')" popover="hint" class="hint">{{ description }}</span>
      <template v-for="option in options" :key="option.value">
        <span v-if="option.description" :id="hint.id(option.value)" popover="hint" class="hint">{{ option.description }}</span>
      </template>
    </template>
  </div>
</template>
