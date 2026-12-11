<script setup lang="ts">
/**
 * "Executar agora": cria um WorkflowRun (`POST /workflows/{id}/runs`).
 * Tema e data são opcionais; a data é digitada em horário de São Paulo e
 * enviada em ISO UTC.
 */
import type { WorkflowRunInput, WorkflowRunListItem } from '~~/shared/types/workflows'
import { localInputToIso } from '~/utils/admin-content'

const props = defineProps<{ open: boolean; workflow: { id: number; name: string; topics: string[]; is_active: boolean } }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; created: [run: WorkflowRunListItem] }>()

const api = useAdminApi()
const topic = ref('')
const scheduledFor = ref('')
const errors = reactive<{ topic?: string; scheduled_for?: string; form?: string }>({})
const busy = ref(false)

watch(
  () => props.open,
  (open) => {
    if (!open) return
    topic.value = ''
    scheduledFor.value = ''
    for (const k of Object.keys(errors)) delete errors[k as keyof typeof errors]
  },
)

async function submit() {
  for (const k of Object.keys(errors)) delete errors[k as keyof typeof errors]
  const body: WorkflowRunInput = {}
  const t = topic.value.trim()
  if (t) body.topic = t

  if (scheduledFor.value) {
    const iso = localInputToIso(scheduledFor.value)
    if (!iso) errors.scheduled_for = 'Data inválida.'
    else if (new Date(iso).getTime() < Date.now() - 5 * 60_000) errors.scheduled_for = 'A data não pode estar no passado.'
    else body.scheduled_for = iso
  }
  if (errors.topic || errors.scheduled_for) return

  busy.value = true
  try {
    const run = await api.post<WorkflowRunListItem>(`/workflows/${props.workflow.id}/runs`, body)
    emit('created', run)
    emit('update:open', false)
  } catch (e) {
    const err = e as AdminApiError
    errors.topic = err.fields.topic
    errors.scheduled_for = err.fields.scheduled_for
    errors.form = err.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AdminConfirmDialog
    :open="open"
    :title="`Executar ${workflow.name}`"
    confirm-label="Executar"
    wide
    :loading="busy"
    @update:open="emit('update:open', $event)"
    @confirm="submit"
  >
    <form class="form" @submit.prevent="submit">
      <p v-if="!workflow.is_active" class="warn" role="status">
        <AppIcon name="triangle-alert" :size="18" /> Este fluxo está inativo. Ative-o antes de executar.
      </p>
      <AdminField label="Tema" hint="Opcional: sem tema, o fluxo usa o tema informado nas etapas de pesquisa." :error="errors.topic">
        <AdminInput v-model="topic" :maxlength="300" placeholder="Ex.: como montar um funil de vendas" />
      </AdminField>
      <div v-if="workflow.topics.length" class="sugs" aria-label="Sugestões de tema">
        <button v-for="t in workflow.topics.slice(0, 8)" :key="t" type="button" class="sug" @click="topic = t">{{ t }}</button>
      </div>
      <AdminField label="Executar em" hint="Opcional, horário de Brasília. Vazio = executar agora." :error="errors.scheduled_for">
        <AdminInput v-model="scheduledFor" type="datetime-local" />
      </AdminField>
      <p class="note">A execução percorre as etapas em ordem e pode gastar créditos das chaves de API.</p>
      <p v-if="errors.form" class="err" role="alert">{{ errors.form }}</p>
    </form>
  </AdminConfirmDialog>
</template>

<style scoped>
.form { display: grid; gap: 14px; min-width: 0; text-align: left; }
.form > * { min-width: 0; }
.warn { display: flex; align-items: center; gap: 8px; margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--a-warn-bg); color: var(--a-warn); font-size: 13px; font-weight: 600; }
.sugs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -6px; }
.sug { padding: 4px 10px; border: 1px solid #c9d0ca; border-radius: 999px; background: var(--white); font: inherit; font-size: 13px; cursor: pointer; }
.sug:hover { border-color: var(--forest); }
.note { margin: 0; font-size: 13px; color: var(--muted); }
.err { margin: 0; font-size: 13px; font-weight: 600; color: var(--a-danger); }
</style>
