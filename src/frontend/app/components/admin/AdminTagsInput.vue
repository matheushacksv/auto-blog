<script setup lang="ts">
/**
 * Entrada de tags em chips. Enter ou vírgula adiciona (colar "a, b, c" adiciona
 * as três); duplicadas (sem diferenciar maiúsculas) e vazias são ignoradas;
 * Backspace com o campo vazio remove a última; sair do campo confirma o
 * texto pendente. `max` limita a quantidade.
 */
const props = defineProps<{
  modelValue: string[]
  placeholder?: string
  max?: number
  disabled?: boolean
  id?: string
  invalid?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()
const { aria, invalid: isInvalid } = useAdminField(props)
const draft = ref('')
const input = ref<HTMLInputElement>()

function add(raw: string) {
  const next = [...props.modelValue]
  for (const piece of raw.split(',')) {
    const tag = piece.trim()
    if (!tag || (props.max && next.length >= props.max)) continue
    if (next.some((t) => t.toLowerCase() === tag.toLowerCase())) continue
    next.push(tag)
  }
  if (next.length !== props.modelValue.length) emit('update:modelValue', next)
  draft.value = ''
}

function remove(i: number) {
  emit('update:modelValue', props.modelValue.filter((_, idx) => idx !== i))
  input.value?.focus()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault() // Enter não envia o formulário
    add(draft.value)
  } else if (e.key === 'Backspace' && !draft.value && props.modelValue.length) {
    remove(props.modelValue.length - 1)
  }
}

function onInput() {
  // Colagem com vírgula (ou IME que não dispara keydown) confirma na hora.
  if (draft.value.includes(',')) add(draft.value)
}
</script>

<template>
  <div class="tags a-control" :class="{ disabled, invalid: isInvalid }" @click="input?.focus()">
    <ul class="chips" aria-label="Tags adicionadas">
      <li v-for="(tag, i) in modelValue" :key="tag" class="chip">
        <span>{{ tag }}</span>
        <button type="button" class="x" :aria-label="`Remover ${tag}`" :disabled="disabled" @click.stop="remove(i)">
          <AppIcon name="x" :size="14" />
        </button>
      </li>
    </ul>
    <input
      ref="input"
      v-model="draft"
      v-bind="aria"
      class="field-input"
      type="text"
      :placeholder="modelValue.length ? '' : placeholder"
      :disabled="disabled || (!!max && modelValue.length >= max)"
      @keydown="onKeydown"
      @input="onInput"
      @blur="add(draft)"
    >
  </div>
</template>

<style scoped>
.tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px; cursor: text; }
.tags.invalid { border-color: var(--a-danger); }
.tags:focus-within { outline: 3px solid var(--green); outline-offset: 1px; border-color: var(--forest); }
.chips { display: contents; list-style: none; padding: 0; margin: 0; }
.chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 4px 3px 10px; border-radius: 999px; background: var(--mint); color: var(--forest); font-size: 13px; font-weight: 600; }
.x { display: inline-flex; padding: 3px; border: 0; border-radius: 50%; background: transparent; color: inherit; }
.x:hover { background: rgba(40, 97, 54, 0.15); }
.field-input { flex: 1 1 120px; min-width: 120px; min-height: 30px; border: 0; background: transparent; font-size: 15px; color: var(--ink); }
.field-input:focus-visible { outline: none; }
</style>
