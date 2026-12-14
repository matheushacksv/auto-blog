<script setup lang="ts">
/**
 * Formulário de agente (criar e editar). Faz o próprio salvar/excluir:
 * sem `agent` -> POST /agents e vai para a edição; com `agent` -> PATCH.
 * Erros 422 viram mensagens nos campos; avisa antes de sair com alterações não salvas.
 */
import type { Agent, AgentCategory, AgentEffort, AgentPayload, ProviderCatalog, ProviderName, PublishMode } from '~~/shared/types/agents'
import {
  DEFAULT_INSTRUCTIONS, EFFORT_OPTIONS, MODEL_HINTS, modelProblem,
} from '~/utils/agents'
import { cronProblem } from '~/utils/cron'

const props = defineProps<{ agent?: Agent | null; providers: ProviderCatalog[]; categories: AgentCategory[] }>()
const emit = defineEmits<{ saved: [agent: Agent] }>()

const api = useAdminApi()
const toast = useToast()
const CUSTOM = '__custom__'

const first = props.providers.find((p) => p.has_credential) ?? props.providers[0]
const a = props.agent

const form = reactive({
  name: a?.name ?? '',
  description: a?.description ?? '',
  instructions: a?.instructions ?? DEFAULT_INSTRUCTIONS,
  language: a?.language ?? 'pt-BR',
  target_words: (a?.target_words ?? 1200) as number | null,
  topics: [...(a?.topics ?? [])],
  category_id: (a?.category?.id ?? null) as number | null,
  default_tags: [...(a?.default_tags ?? [])],
  use_web_search: a?.use_web_search ?? true,
  provider: (a?.provider ?? first?.provider ?? 'anthropic') as ProviderName,
  effort: (a?.effort ?? 'high') as AgentEffort,
  publish_mode: (a?.publish_mode ?? 'review') as PublishMode,
  flow_only: a?.flow_only ?? false,
  cron_expression: a?.cron_expression ?? '',
  is_active: a?.is_active ?? true,
})

// Modelo: um dos sugeridos do catálogo ou "personalizado" (id livre, validado pelo padrão do provedor).
const catalogOf = (p: ProviderName) => props.providers.find((x) => x.provider === p)
const modelChoice = ref<string>(a ? (catalogOf(a.provider)?.models.includes(a.model) ? a.model : CUSTOM) : (first?.default_model ?? ''))
const customModel = ref(a && modelChoice.value === CUSTOM ? a.model : '')

const model = computed(() => (modelChoice.value === CUSTOM ? customModel.value.trim() : modelChoice.value))

const providerOptions = computed(() =>
  props.providers.map((p) => ({
    value: p.provider,
    label: p.has_credential ? p.label : `${p.label} (sem chave de API)`,
    // Mantém selecionável o provedor já gravado no agente, para o formulário não "perder" o valor.
    disabled: !p.has_credential && p.provider !== a?.provider,
  })),
)
const providerWithoutKey = computed(() => catalogOf(form.provider) && !catalogOf(form.provider)!.has_credential)
const modelOptions = computed(() => [
  ...(catalogOf(form.provider)?.models ?? []).map((m) => ({ value: m, label: m })),
  { value: CUSTOM, label: 'Personalizado…' },
])

watch(
  () => form.provider,
  (p) => {
    // Trocar de provedor invalida o modelo anterior: volta ao padrão do novo.
    if (modelChoice.value !== CUSTOM && !catalogOf(p)?.models.includes(modelChoice.value)) modelChoice.value = catalogOf(p)?.default_model ?? ''
  },
)

const categoryOptions = computed(() => props.categories.map((c) => ({ value: c.id, label: c.name })))
const effortHelp = computed(() => EFFORT_OPTIONS.find((e) => e.value === form.effort)?.help)

// ---------- Salvar ----------

const errors = reactive<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)

function payload(): AgentPayload {
  return {
    name: form.name.trim(),
    description: form.description.trim(),
    instructions: form.instructions.trim(),
    language: form.language.trim() || 'pt-BR',
    topics: form.topics,
    category_id: form.category_id,
    default_tags: form.default_tags,
    target_words: Number(form.target_words),
    provider: form.provider,
    model: model.value,
    effort: form.effort,
    use_web_search: form.use_web_search,
    publish_mode: form.publish_mode,
    flow_only: form.flow_only,
    cron_expression: form.cron_expression.trim(),
    is_active: form.is_active,
  }
}

const snapshot = () => JSON.stringify(payload())
const baseline = ref(snapshot())
const files = ref<File[]>([])
const removed = ref<number[]>([])
const documents = ref(a?.documents ?? [])
const attachmentsChanged = computed(() => !!(files.value.length || removed.value.length))
const dirty = computed(() => attachmentsChanged.value || snapshot() !== baseline.value)
const expanded = ref(false)
const preferences = ref<HTMLDetailsElement>()
const scheduling = ref<HTMLDetailsElement>()

function revealErrors() {
  if (preferences.value && ['language', 'category', 'default_tags', 'target_words', 'topics'].some(key => errors[key])) {
    preferences.value.open = true
  }
  if (scheduling.value && errors.cron_expression) scheduling.value.open = true
  nextTick(() => document.querySelector<HTMLElement>('.agent-form [aria-invalid="true"], .agent-form [role="alert"][tabindex]')?.focus())
}

function saveAgent(body: AgentPayload) {
  if (attachmentsChanged.value) {
    const upload = new FormData()
    upload.append('data', JSON.stringify(props.agent ? { ...body, remove_ids: removed.value } : body))
    for (const file of files.value) upload.append('files', file)
    const path = props.agent ? `/agents/${props.agent.id}` : '/agents'
    return api.post<Agent>(`${path}/with-documents`, upload)
  }
  return props.agent
    ? api.patch<Agent>(`/agents/${props.agent.id}`, body)
    : api.post<Agent>('/agents', body)
}

function validate(): boolean {
  const p = payload()
  const e: Record<string, string> = {}
  if (!p.name) e.name = 'Informe o nome do agente.'
  if (!p.instructions) e.instructions = 'Escreva as instruções do agente.'
  if (!Number.isInteger(p.target_words) || p.target_words < 300 || p.target_words > 5000) e.target_words = 'Use entre 300 e 5000 palavras.'
  if (modelChoice.value === CUSTOM) {
    const m = modelProblem(p.provider, p.model, catalogOf(p.provider)?.pattern)
    if (m) e.model = m
  }
  const c = cronProblem(p.cron_expression)
  if (c) e.cron_expression = c
  else if (!p.flow_only && p.cron_expression && !p.topics.length) e.topics = 'Agendamento precisa de pelo menos um tema para o agente sortear.'
  for (const k of Object.keys(errors)) delete errors[k]
  Object.assign(errors, e)
  return !Object.keys(e).length
}

async function save() {
  if (saving.value) return
  formError.value = ''
  if (!validate()) {
    formError.value = 'Confira os campos destacados.'
    revealErrors()
    return
  }
  saving.value = true
  try {
    const saved = await saveAgent(payload())
    documents.value = saved.documents ?? []
    files.value = []
    removed.value = []
    baseline.value = snapshot() // senão o aviso de "alterações não salvas" dispara na navegação seguinte
    toast.success(props.agent ? 'Agente salvo' : 'Agente criado')
    emit('saved', saved)
    if (!props.agent) await navigateTo(`/admin/agentes/${saved.id}`)
  } catch (e) {
    const err = e as AdminApiError
    for (const k of Object.keys(errors)) delete errors[k]
    for (const [k, v] of Object.entries(err.fields)) errors[k === 'category_id' ? 'category' : k] = v
    formError.value = err.message
    revealErrors()
    toast.error(formError.value)
  } finally {
    saving.value = false
  }
}

// ---------- Excluir ----------

const askDelete = ref(false)
const deleting = ref(false)
async function remove() {
  if (!props.agent) return
  deleting.value = true
  try {
    await api.del(`/agents/${props.agent.id}`)
    baseline.value = snapshot()
    files.value = []
    removed.value = []
    toast.success('Agente excluído')
    askDelete.value = false
    await navigateTo('/admin/agentes')
  } catch (e) {
    toast.error((e as AdminApiError).message)
  } finally {
    deleting.value = false
  }
}

// ---------- Alterações não salvas ----------

onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('Há alterações não salvas. Sair mesmo assim?')) return false
})
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

defineExpose({ dirty })
</script>

<template>
  <form class="agent-form" novalidate @submit.prevent="save">
    <p v-if="formError" class="banner err" role="alert" tabindex="-1">{{ formError }}</p>

    <fieldset class="layout" :disabled="saving">
      <div class="column">
        <AdminCard title="Perfil do agente">
          <template #actions>
            <AdminToggle v-model="form.is_active" :label="form.is_active ? 'Ativo' : 'Inativo'" />
          </template>
          <div class="cols">
            <AdminField label="Nome" required :error="errors.name">
              <AdminInput v-model="form.name" :maxlength="100" placeholder="Ex.: Redator de gestão comercial" />
            </AdminField>
            <AdminField label="Descrição" :error="errors.description">
              <AdminInput v-model="form.description" :maxlength="300" />
            </AdminField>
          </div>
          <div class="instructions">
            <button type="button" class="expand" :aria-expanded="expanded" @click="expanded = !expanded">
              {{ expanded ? 'Recolher' : 'Expandir' }}
              <AppIcon :name="expanded ? 'chevron-up' : 'chevron-down'" />
            </button>
            <AdminField
              label="Instruções"
              required
              :error="errors.instructions"
            >
              <AdminTextarea v-model="form.instructions" :rows="5" :class="{ compact: !expanded }" />
            </AdminField>
          </div>
          <AdminAgentDocuments
            v-model:files="files"
            v-model:removed="removed"
            :documents="documents"
            :saving="saving"
            :error="errors.documents"
          />
        </AdminCard>

        <details ref="preferences">
          <summary>Preferências de escrita <small>{{ form.language }} · {{ form.target_words }} palavras</small></summary>
          <div class="stack">
            <div class="cols">
              <AdminField label="Idioma" :error="errors.language">
                <AdminInput v-model="form.language" :maxlength="16" />
              </AdminField>
              <AdminField label="Tamanho alvo (palavras)" hint="Entre 300 e 5000." :error="errors.target_words">
                <AdminInput v-model="form.target_words" type="number" />
              </AdminField>
              <AdminField label="Categoria" :error="errors.category">
                <AdminSelect v-model="form.category_id" :options="categoryOptions" placeholder="Sem categoria" />
              </AdminField>
            </div>
            <AdminField
              label="Temas"
              hint="O agente sorteia um tema por execução agendada."
              :error="errors.topics"
            >
              <AdminTagsInput v-model="form.topics" :max="30" placeholder="Digite um tema e tecle Enter" />
            </AdminField>
            <AdminField label="Tags padrão" hint="Aplicadas a todo artigo gerado." :error="errors.default_tags">
              <AdminTagsInput v-model="form.default_tags" placeholder="Digite uma tag e tecle Enter" />
            </AdminField>
          </div>
        </details>
      </div>

      <div class="column">
        <AdminCard title="Como o agente trabalha">
          <AdminToggle v-model="form.flow_only" label="Apenas em fluxos" />
          <p class="hint flow-only-hint">Quando ativo, este agente só participa de fluxos. Execuções individuais pendentes ficam pausadas.</p>
        </AdminCard>
        <AdminCard title="Modelo de IA">
          <div class="stack">
            <div class="cols">
              <AdminField label="Provedor" :error="errors.provider">
                <AdminSelect v-model="form.provider" :options="providerOptions" />
              </AdminField>
              <AdminField label="Modelo" :error="modelChoice === CUSTOM ? undefined : errors.model">
                <AdminSelect v-model="modelChoice" :options="modelOptions" />
              </AdminField>
              <AdminField label="Esforço" :hint="effortHelp" :error="errors.effort">
                <AdminSelect v-model="form.effort" :options="EFFORT_OPTIONS.map((e) => ({ value: e.value, label: e.label }))" />
              </AdminField>
            </div>
            <AdminField v-if="modelChoice === CUSTOM" label="Id do modelo personalizado" :hint="MODEL_HINTS[form.provider]" :error="errors.model">
              <AdminInput v-model="customModel" :maxlength="100" autocomplete="off" placeholder="claude-…" />
            </AdminField>
            <p v-if="providerWithoutKey" class="banner warn">
              Não há chave de API para este provedor, então o agente não conseguirá gerar artigos.
              <NuxtLink to="/admin/chaves">Cadastrar chave</NuxtLink>
            </p>
            <p v-else-if="providers.some((p) => !p.has_credential)" class="hint">
              Provedores sem chave ficam desativados na lista. <NuxtLink to="/admin/chaves">Cadastrar chave</NuxtLink>
            </p>
            <AdminToggle v-model="form.use_web_search" label="Pesquisar na web" />
          </div>
        </AdminCard>

        <AdminCard v-if="!form.flow_only" title="Publicação">
          <fieldset class="modes">
            <legend class="sr-only">Modo de publicação</legend>
            <label class="mode" :class="{ on: form.publish_mode === 'review' }">
              <input v-model="form.publish_mode" type="radio" name="publish_mode" value="review">
              <span><strong>Enviar para revisão</strong><small>A equipe aprova antes de publicar.</small></span>
            </label>
            <label class="mode" :class="{ on: form.publish_mode === 'publish' }">
              <input v-model="form.publish_mode" type="radio" name="publish_mode" value="publish">
              <span><strong>Publicar automaticamente</strong><small>O artigo vai direto para o blog.</small></span>
            </label>
          </fieldset>
          <p v-if="form.publish_mode === 'publish'" class="banner warn" data-testid="publish-warning">
            <AppIcon name="triangle-alert" :size="18" />
            Cuidado: conteúdo escrito por IA será publicado sem ninguém revisar. Confira as instruções e o tema antes de ligar o agendamento.
          </p>
        </AdminCard>

        <details v-if="!form.flow_only" ref="scheduling">
          <summary>Agendamento <small>{{ form.cron_expression ? 'Configurado' : 'Manual' }}</small></summary>
          <div class="stack">
            <AdminCronBuilder v-model="form.cron_expression" :error="errors.cron_expression" />
          </div>
        </details>
      </div>
    </fieldset>

    <div class="bar">
      <button type="submit" class="btn" :disabled="saving" :aria-busy="saving">{{ saving ? 'Salvando…' : agent ? 'Salvar alterações' : 'Criar agente' }}</button>
      <NuxtLink to="/admin/agentes" class="btn btn-ghost">Cancelar</NuxtLink>
      <span v-if="dirty" class="dirty">Alterações não salvas</span>
      <button v-if="agent" type="button" class="btn btn-ghost del" @click="askDelete = true"><AppIcon name="trash" :size="16" /> Excluir</button>
    </div>

    <AdminConfirmDialog v-model:open="askDelete" title="Excluir este agente?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove">
      O agente, seus documentos e o histórico das execuções dele serão apagados. Os artigos já gerados continuam no blog.
    </AdminConfirmDialog>
  </form>
</template>

<style scoped>
.agent-form { min-width: 0; }
.layout { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(345px, 1fr); gap: 16px; min-width: 0; padding: 0; margin: 0; border: none; align-items: start; }
.column, .stack { display: grid; gap: 14px; min-width: 0; }
.cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.column:last-child .cols > :last-child { grid-column: 1 / -1; }
.column :deep(.head) { padding: 12px 16px; }
.column :deep(.card > .body) { padding: 16px; }
.column :deep(.a-control) { min-width: 0; }
.instructions { position: relative; margin: 16px 0 20px; }
.instructions :deep(.compact) { max-height: 168px; }
.expand { position: absolute; right: 0; top: -3px; display: flex; align-items: center; gap: 4px; padding: 3px; color: var(--forest); background: none; border: none; font: inherit; font-size: 12px; font-weight: 600; }
details { min-width: 0; padding: 14px 16px; border-radius: var(--radius); border: 1px solid var(--line); background: white; }
summary { cursor: pointer; font-weight: 650; font-size: 14px; }
summary small { float: right; font-weight: 500; color: var(--muted); }
details[open] .stack { margin-top: 16px; }
@media (max-width: 1080px) {
  .layout { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .cols { grid-template-columns: minmax(0, 1fr); }
  summary small { display: none; }
  .agent-form .bar { position: static; }
}
.banner { display: flex; align-items: center; gap: 10px; margin: 0; padding: 12px 16px; border-radius: var(--radius); font-size: 14px; }
.banner.err { margin-bottom: 12px; background: var(--a-danger-bg); color: var(--a-danger); font-weight: 600; }
.banner.warn { margin-top: 14px; background: var(--a-warn-bg); color: var(--a-warn); }
.banner a { margin-left: auto; font-weight: 600; text-decoration: underline; }
.hint { margin: 0; font-size: 13px; color: var(--muted); }
.flow-only-hint { margin-top: 8px; }
.hint a { color: var(--forest); font-weight: 600; text-decoration: underline; }
.modes { display: grid; gap: 10px; border: 0; padding: 0; margin: 0; }
.mode { display: flex; gap: 12px; align-items: flex-start; padding: 10px 12px; border: 1px solid #c9d0ca; border-radius: var(--a-radius); cursor: pointer; }
.mode.on { border-color: var(--forest); background: #f4f9f5; }
.mode input { margin-top: 4px; accent-color: var(--forest); }
.mode span { display: grid; gap: 2px; }
.mode small { color: var(--muted); font-size: 13px; }
.bar { position: sticky; bottom: 0; display: flex; align-items: center; gap: 12px; padding: 14px 0; background: linear-gradient(to top, var(--bg, #fff) 70%, transparent); flex-wrap: wrap; }
@media (max-height: 700px) { .bar { position: static; } }
.dirty { font-size: 13px; color: var(--a-warn); font-weight: 600; }
.del { margin-left: auto; color: var(--a-danger); }
</style>
