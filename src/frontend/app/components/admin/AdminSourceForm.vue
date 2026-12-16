<script setup lang="ts">
import type { SourceRule } from '~~/shared/types/sources'
import { buildSourcePayload, diffSourcePayload, emptySourceForm, SOURCE_NAME_MAX, sourceToForm, validateSource, type SourceFormState } from '~/utils/sources'

/**
 * Formulário inline de fonte (criar e editar). Domínios e aliases entram em chips
 * (Enter ou vírgula). PATCH só com o que mudou; erros do backend caem no campo.
 */
const props = defineProps<{ item?: SourceRule | null }>()
const emit = defineEmits<{ saved: [rule: SourceRule]; cancel: [] }>()

const api = useAdminApi()
const toast = useToast()
const baseline = computed<SourceFormState>(() => (props.item ? sourceToForm(props.item) : emptySourceForm()))
const form = reactive<SourceFormState>({ ...baseline.value, domains: [...baseline.value.domains], aliases: [...baseline.value.aliases] })
const busy = ref(false)
const { errors, clear, apply } = useFormErrors(['name', 'domains', 'aliases', 'is_active'])

async function submit() {
  if (busy.value) return
  clear()
  const local = validateSource(form)
  if (Object.keys(local).length) {
    errors.value = local
    return
  }
  busy.value = true
  try {
    let out: SourceRule
    if (props.item) {
      const body = diffSourcePayload(form, baseline.value)
      if (!Object.keys(body).length) return void emit('cancel')
      out = await api.patch<SourceRule>(`/sources/${props.item.id}`, body)
      toast.success('Fonte atualizada.')
    } else {
      out = await api.post<SourceRule>('/sources', buildSourcePayload(form))
      toast.success('Fonte criada.')
    }
    emit('saved', out)
  } catch (e) {
    apply(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="source-form" novalidate data-testid="source-form" @submit.prevent="submit">
    <AdminField label="Nome" required :error="errors.name" hint="Como aparece no texto. Ex.: Growth Machine">
      <AdminInput v-model="form.name" :maxlength="SOURCE_NAME_MAX" @update:model-value="clear('name')" />
    </AdminField>
    <AdminField label="Domínios" required :error="errors.domains" hint="Enter ou vírgula adiciona. Ex.: growthmachine.com.br">
      <AdminTagsInput v-model="form.domains" placeholder="exemplo.com.br" @update:model-value="clear('domains')" />
    </AdminField>
    <AdminField label="Aliases" :error="errors.aliases" hint="Outras grafias do nome. Opcional.">
      <AdminTagsInput v-model="form.aliases" placeholder="MKT 4 EDU" @update:model-value="clear('aliases')" />
    </AdminField>
    <AdminField label="Ativa">
      <AdminToggle v-model="form.is_active" :label="form.is_active ? 'Ativa' : 'Inativa'" />
    </AdminField>
    <div class="buttons">
      <button type="submit" class="btn btn-sm" :disabled="busy">{{ busy ? 'Salvando…' : item ? 'Salvar' : 'Adicionar' }}</button>
      <button type="button" class="btn btn-ghost btn-sm" @click="emit('cancel')">Cancelar</button>
    </div>
  </form>
</template>

<style scoped>
.source-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.buttons { grid-column: 1 / -1; display: flex; gap: 10px; }
@media (max-width: 800px) { .source-form { grid-template-columns: minmax(0, 1fr); } }
</style>
