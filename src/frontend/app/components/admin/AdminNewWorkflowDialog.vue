<script setup lang="ts">
/**
 * "Novo fluxo": escolher um modelo (GET /workflows/templates) ou começar em
 * branco. Quem usa recebe `choose` com a chave do modelo (null = em branco).
 */
import type { WorkflowTemplate } from '~~/shared/types/workflows'
import { workflowKindsFromSteps } from '~/utils/workflows'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; choose: [templateKey: string | null] }>()

const api = useAdminApi()
const templates = ref<WorkflowTemplate[]>([])
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    templates.value = await api.get<WorkflowTemplate[]>('/workflows/templates')
  } catch (e) {
    error.value = (e as AdminApiError).message
  } finally {
    loading.value = false
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) load()
  },
)
</script>

<template>
  <AdminConfirmDialog
    :open="open"
    title="Novo fluxo"
    confirm-label="Começar em branco"
    wide
    @update:open="emit('update:open', $event)"
    @confirm="emit('choose', null)"
  >
    <div class="new">
      <p class="intro">Escolha um modelo pronto para ajustar ou comece com uma trilha vazia.</p>
      <p v-if="loading" class="muted">Carregando modelos…</p>
      <p v-else-if="error" class="err" role="alert">Não foi possível carregar os modelos. {{ error }}</p>
      <p v-else-if="!templates.length" class="muted">Nenhum modelo disponível. Comece em branco.</p>

      <ul v-else class="templates">
        <li v-for="t in templates" :key="t.key">
          <button type="button" class="template" @click="emit('choose', t.key)">
            <span class="top">
              <span class="name">
                <strong>{{ t.name }}</strong>
                <span v-if="t.workflow.mode === 'refresh'" class="mode">Atualização</span>
              </span>
              <AdminWorkflowMiniDiagram :kinds="workflowKindsFromSteps(t.workflow.steps ?? [])" />
            </span>
            <small>{{ t.description }}</small>
            <span class="count">{{ (t.workflow.steps ?? []).length }} etapas</span>
          </button>
        </li>
      </ul>
    </div>
  </AdminConfirmDialog>
</template>

<style scoped>
.new { display: grid; gap: 12px; min-width: 0; text-align: left; }
.intro { margin: 0; font-size: 14px; }
.templates { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.template { display: grid; gap: 4px; width: 100%; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--white); text-align: left; font: inherit; }
.template:hover, .template:focus-visible { border-color: var(--green); background: #f4f9f5; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.top strong { font-size: 14.5px; }
.name { display: inline-flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.mode { padding: 2px 7px; border-radius: 999px; background: var(--a-info-bg); color: var(--a-info); font-size: 10px; font-weight: 700; text-transform: uppercase; }
.template small { font-size: 13px; color: var(--muted); }
.count { font-size: 11.5px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
.muted { margin: 0; color: var(--muted); font-size: 14px; }
.err { margin: 0; color: var(--a-danger); font-size: 13px; font-weight: 600; }
</style>
