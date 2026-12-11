<script setup lang="ts">
/** Área de texto que cresce com o conteúdo (mínimo `rows`, teto de 60vh, depois rola). */
const props = withDefaults(
  defineProps<{
    modelValue?: string | null
    rows?: number
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    id?: string
    name?: string
    maxlength?: number
    invalid?: boolean
  }>(),
  { modelValue: '', rows: 3 },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { aria } = useAdminField(props)
const el = ref<HTMLTextAreaElement>()
defineExpose({ focus: () => el.value?.focus() })

function grow() {
  const t = el.value
  if (!t) return
  t.style.height = 'auto'
  t.style.height = `${t.scrollHeight + 2}px`
}
onMounted(grow)
// Valor trocado de fora (carregou o artigo, limpou o formulário) também reajusta.
watch(() => props.modelValue, () => nextTick(grow))
</script>

<template>
  <textarea
    ref="el"
    v-bind="aria"
    class="a-control area"
    :rows="rows"
    :value="modelValue ?? ''"
    :name="name"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :maxlength="maxlength"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value); grow()"
  />
</template>

<style scoped>
.area { resize: vertical; max-height: 60vh; overflow-y: auto; }
</style>
