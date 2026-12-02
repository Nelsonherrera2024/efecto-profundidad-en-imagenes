<script setup lang="ts">
import { Switch, SwitchThumb } from '@ui-sdk/vue/switch'
import { useHint } from './hint'

defineProps<{
  label: string
  /** A short note under the label, always visible. */
  hint?: string
  /** Shown on hover or focus of the label. */
  description?: string
  /** Can't be changed; the description still shows, so say why there. */
  disabled?: boolean
}>()
const checked = defineModel<boolean>({ required: true })
const tip = useHint()
</script>

<template>
  <!-- Without a description the whole row is a label; with one, the name is a button (interest invokers need one) that also toggles. -->
  <component :is="description ? 'div' : 'label'" class="flex gap-3 items-center justify-between" :class="disabled ? 'opacity-45' : 'cursor-pointer'">
    <span class="flex flex-col items-start">
      <button
        v-if="description"
        type="button"
        class="hint-trigger text-[12.5px] font-mono"
        v-bind="tip.trigger('label', description)"
        @click="disabled || (checked = !checked)"
      >
        {{ label }}
      </button>
      <span v-else class="text-[12.5px] font-mono">{{ label }}</span>
      <span v-if="hint" class="text-xs muted">{{ hint }}</span>
    </span>
    <Switch v-model:checked="checked" :disabled="disabled" :aria-label="description ? label : undefined">
      <SwitchThumb />
    </Switch>
    <span v-if="description && tip.native()" :id="tip.id('label')" popover="hint" class="hint">{{ description }}</span>
  </component>
</template>
