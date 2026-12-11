<script setup lang="ts">
/**
 * "Gerar agora": cria uma execução do agente (`POST /agents/{id}/jobs`).
 * Sem tema, o backend sorteia um do pool do agente; sem data, roda já.
 * Datas em horário de Brasília (datetime-local) e enviadas em ISO UTC.
 * Quem usa recebe `created` com a execução e decide o que mostrar.
 */
import type { Job, JobInput, PublishMode } from '~~/shared/types/agents'
import { localInputToIso } from '~/utils/admin-content'

const props = defineProps<{ open: boolean; agent: { id: number; name: string; topics: string[]; publish_mode: PublishMode } }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; created: [job: Job] }>()

const api = useAdminApi()
const topic = ref('')
const scheduledFor = ref('')
const publishAt = ref('')
const errors = reactive<{ topic?: string; scheduled_for?: string; publish_at?: string; form?: string }>({})
const busy = ref(false)

watch(
  () => props.open,
  (o) => {
    if (!o) return
    topic.value = scheduledFor.value = publishAt.value = ''
    for (const k of Object.keys(errors)) delete errors[k as keyof typeof errors]
  },
)


async function submit() {
  for (const k of Object.keys(errors)) delete errors[k as keyof typeof errors]
  const body: JobInput = {}
  const t = topic.value.trim()
  if (t) body.topic = t
  else if (!props.agent.topics.length) errors.topic = 'Informe um tema: este agente não tem temas cadastrados.'

  let start = Date.now()
  if (scheduledFor.value) {
    const iso = localInputToIso(scheduledFor.value)
    if (!iso) errors.scheduled_for = 'Data inválida.'
    else if (new Date(iso).getTime() < Date.now() - 5 * 60_000) errors.scheduled_for = 'A data não pode estar no passado.'
    else {
      body.scheduled_for = iso
      start = new Date(iso).getTime()
    }
  }
  if (props.agent.publish_mode === 'publish' && publishAt.value) {
    const iso = localInputToIso(publishAt.value)
    if (!iso) errors.publish_at = 'Data inválida.'
    else if (new Date(iso).getTime() < start) errors.publish_at = 'A publicação deve ser depois da execução.'
    else body.publish_at = iso
  }
  if (errors.topic || errors.scheduled_for || errors.publish_at) return

  busy.value = true
  try {
    const job = await api.post<Job>(`/agents/${props.agent.id}/jobs`, body)
    emit('created', job)
    emit('update:open', false)
  } catch (e) {
    const err = e as AdminApiError
    errors.topic = err.fields.topic
    errors.scheduled_for = err.fields.scheduled_for
    errors.publish_at = err.fields.publish_at
    errors.form = err.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AdminConfirmDialog
    :open="open"
    :title="`Gerar artigo com ${agent.name}`"
    confirm-label="Gerar"
    wide
    :loading="busy"
    @update:open="emit('update:open', $event)"
    @confirm="submit"
  >
    <form class="form" @submit.prevent="submit">
      <AdminField label="Tema" hint="Opcional: sem tema, o agente escolhe um do pool de temas." :error="errors.topic">
        <AdminInput v-model="topic" :maxlength="300" placeholder="Ex.: como montar um funil de vendas" />
      </AdminField>
      <div v-if="agent.topics.length" class="sugs" aria-label="Sugestões de tema">
        <button v-for="t in agent.topics.slice(0, 8)" :key="t" type="button" class="sug" @click="topic = t">{{ t }}</button>
      </div>
      <AdminField label="Executar em" hint="Opcional, horário de Brasília. Vazio = executar agora." :error="errors.scheduled_for">
        <AdminInput v-model="scheduledFor" type="datetime-local" />
      </AdminField>
      <AdminField
        v-if="agent.publish_mode === 'publish'"
        label="Publicar em"
        hint="Opcional, horário de Brasília. Vazio = publica assim que ficar pronto."
        :error="errors.publish_at"
      >
        <AdminInput v-model="publishAt" type="datetime-local" />
      </AdminField>
      <p v-else class="note">Este agente envia o artigo para revisão: nada é publicado sem aprovação.</p>
      <p v-if="errors.form" class="err" role="alert">{{ errors.form }}</p>
      <p class="note">Cada execução consome créditos da chave de API do provedor.</p>
    </form>
  </AdminConfirmDialog>
</template>

<style scoped>
.form { display: grid; gap: 14px; min-width: 0; text-align: left; }
.form > * { min-width: 0; }
.sugs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -6px; }
.sug { padding: 4px 10px; border: 1px solid #c9d0ca; border-radius: 999px; background: var(--white); font: inherit; font-size: 13px; cursor: pointer; }
.sug:hover { border-color: var(--forest); }
.note { margin: 0; font-size: 13px; color: var(--muted); }
.err { margin: 0; font-size: 13px; font-weight: 600; color: var(--a-danger); }
</style>
