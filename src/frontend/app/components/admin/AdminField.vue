<script setup lang="ts">
/**
 * Rótulo + controle + ajuda + erro. Os controles dentro dele (AdminInput,
 * AdminTextarea, AdminSelect, AdminToggle, AdminTagsInput) recebem sozinhos o
 * `id`, `aria-invalid`, `aria-describedby` e `aria-required`:
 *
 *   <AdminField label="Título" :error="errors.title" hint="Até 120 caracteres" required>
 *     <AdminInput v-model="form.title" />
 *   </AdminField>
 *
 * Para um controle próprio, o slot expõe `{ id, describedBy, invalid }`.
 * `for` troca o id gerado (raro).
 */
import { ADMIN_FIELD_KEY } from '~/composables/useAdminField'

const props = defineProps<{ label: string; hint?: string; error?: string | null; required?: boolean; for?: string }>()

const uid = useId()
const id = props.for ?? `f-${uid}`
const hintId = `${id}-hint`
const errorId = `${id}-error`

const invalid = computed(() => !!props.error)
const describedBy = computed(() => {
  const ids = [props.hint && hintId, props.error && errorId].filter(Boolean)
  return ids.length ? ids.join(' ') : undefined
})

provide(ADMIN_FIELD_KEY, { id, describedBy, invalid, required: computed(() => !!props.required) })
</script>

<template>
  <div class="field">
    <label :for="id" class="lbl">
      {{ label }}<span v-if="required" class="req" aria-hidden="true"> *</span>
    </label>
    <slot :id="id" :described-by="describedBy" :invalid="invalid" />
    <p v-if="hint" :id="hintId" class="hint">{{ hint }}</p>
    <p v-if="error" :id="errorId" class="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.lbl { font-size: 13px; font-weight: 650; color: var(--ink); }
.req { color: var(--a-danger); }
.hint { font-size: 12.5px; color: var(--muted); }
.error { font-size: 12.5px; font-weight: 600; color: var(--a-danger); }
</style>
