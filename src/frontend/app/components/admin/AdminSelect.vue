<script setup lang="ts">
/**
 * Select nativo. `options` com `value` string ou número (o tipo é preservado
 * no `v-model`). Com `placeholder`, existe uma opção vazia que emite `null`.
 */
export interface AdminSelectOption {
  value: string | number
  label: string
  disabled?: boolean
}
const props = defineProps<{
  modelValue?: string | number | null
  options: AdminSelectOption[]
  placeholder?: string
  disabled?: boolean
  id?: string
  name?: string
  invalid?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string | number | null] }>()
const { aria } = useAdminField(props)

function onChange(e: Event) {
  const raw = (e.target as HTMLSelectElement).value
  const opt = props.options.find((o) => String(o.value) === raw)
  emit('update:modelValue', opt ? opt.value : null)
}
</script>

<template>
  <select v-bind="aria" class="a-control sel" :name="name" :disabled="disabled" :value="modelValue ?? ''" @change="onChange">
    <option v-if="placeholder" value="">{{ placeholder }}</option>
    <option v-for="o in options" :key="o.value" :value="o.value" :disabled="o.disabled">{{ o.label }}</option>
  </select>
</template>

<style scoped>
.sel { cursor: pointer; }
</style>
