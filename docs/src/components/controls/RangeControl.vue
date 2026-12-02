<script setup lang="ts">
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from '@ui-sdk/vue/slider'
import { useHint } from './hint'

defineProps<{
  label: string
  /** Shown on hover or focus of the label. */
  description?: string
  min: number
  max: number
  step: number
  format?: Intl.NumberFormatOptions | ((value: number) => string)
}>()
const value = defineModel<number>({ required: true })
const hint = useHint()
</script>

<template>
  <Slider v-model:value="value" :min="min" :max="max" :step="step" :format="format">
    <div class="flex items-baseline justify-between">
      <button v-if="description" type="button" class="hint-trigger text-[12.5px] font-mono" v-bind="hint.trigger('label', description)">
        {{ label }}
      </button>
      <span v-else class="text-[12.5px] font-mono">{{ label }}</span>
      <SliderValue />
    </div>
    <SliderControl>
      <SliderTrack>
        <SliderIndicator />
        <SliderThumb :aria-label="label" />
      </SliderTrack>
    </SliderControl>
    <span v-if="description && hint.native()" :id="hint.id('label')" popover="hint" class="hint">{{ description }}</span>
  </Slider>
</template>
