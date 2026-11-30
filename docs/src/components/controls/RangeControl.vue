<script setup lang="ts">
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from '@ui-sdk/vue/slider'

defineProps<{
  label: string
  min: number
  max: number
  step: number
  format?: Intl.NumberFormatOptions | ((value: number) => string)
}>()
const value = defineModel<number>({ required: true })
</script>

<template>
  <Slider v-model:value="value" :min="min" :max="max" :step="step" :format="format">
    <div class="flex items-baseline justify-between">
      <span class="text-[12.5px] font-mono">{{ label }}</span>
      <SliderValue />
    </div>
    <SliderControl>
      <SliderTrack>
        <SliderIndicator />
        <SliderThumb :aria-label="label" />
      </SliderTrack>
    </SliderControl>
  </Slider>
</template>
