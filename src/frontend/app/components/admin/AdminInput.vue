<script setup lang="ts">
/**
 * Campo de texto. `v-model` string; com `type="number"` o modelo é
 * `number | null`. Dentro de `AdminField` liga id/aria sozinho.
 */
const props = withDefaults(
  defineProps<{
    modelValue?: string | number | null
    type?: 'text' | 'email' | 'password' | 'url' | 'number' | 'search' | 'datetime-local' | 'date'
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    id?: string
    name?: string
    autocomplete?: string
    maxlength?: number
    invalid?: boolean
  }>(),
  { modelValue: '', type: 'text' },
)
const emit = defineEmits<{ 'update:modelValue': [value: string | number | null] }>()
const { aria } = useAdminField(props)
const el = ref<HTMLInputElement>()
defineExpose({ focus: () => el.value?.focus() })

function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value
  emit('update:modelValue', props.type === 'number' ? (v === '' ? null : Number(v)) : v)
}
</script>

<template>
  <input
    ref="el"
    v-bind="aria"
    class="a-control"
    :type="type"
    :value="modelValue ?? ''"
    :name="name"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :autocomplete="autocomplete"
    :maxlength="maxlength"
    @input="onInput"
  >
</template>
