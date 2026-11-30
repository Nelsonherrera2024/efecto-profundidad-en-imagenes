<script setup lang="ts">
import { Switch, SwitchThumb } from '@ui-sdk/vue/switch'

defineProps<{ label: string, hint?: string }>()
const checked = defineModel<boolean>({ required: true })
</script>

<template>
  <label class="flex gap-3 cursor-pointer items-center justify-between">
    <span class="flex flex-col">
      <span class="text-[12.5px] font-mono">{{ label }}</span>
      <span v-if="hint" class="text-xs muted">{{ hint }}</span>
    </span>
    <Switch v-model:checked="checked">
      <SwitchThumb />
    </Switch>
  </label>
</template>
