<script setup lang="ts">
/**
 * Interruptor (`role="switch"`). Dentro de `AdminField` o rótulo vem do campo;
 * solto, use `label` para o texto ao lado. Espaço/Enter alternam.
 */
const props = defineProps<{ modelValue: boolean; label?: string; disabled?: boolean; id?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const { aria } = useAdminField(props)
</script>

<template>
  <span class="wrap">
    <button
      v-bind="aria"
      type="button"
      role="switch"
      class="toggle"
      :aria-checked="modelValue"
      :disabled="disabled"
      @click="emit('update:modelValue', !modelValue)"
    >
      <span class="thumb" aria-hidden="true" />
    </button>
    <label v-if="label" :for="aria.id" class="text">{{ label }}</label>
  </span>
</template>

<style scoped>
.wrap { display: inline-flex; align-items: center; gap: 10px; }
.toggle { position: relative; width: 44px; height: 26px; padding: 0; border: 0; border-radius: 999px; background: #b9c1bb; transition: background 0.15s; }
.toggle[aria-checked='true'] { background: var(--green); }
.thumb { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
.toggle[aria-checked='true'] .thumb { transform: translateX(18px); }
.toggle:disabled { opacity: 0.5; cursor: not-allowed; }
.text { font-size: 14px; font-weight: 600; }
</style>
