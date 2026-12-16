<script setup lang="ts">
import type { SourceRule } from '~~/shared/types/sources'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Fontes' })

const api = useAdminApi()
const toast = useToast()
const { data, status, error, refresh } = await useAsyncData('admin-sources', () => api.get<SourceRule[]>('/sources'), {
  server: false,
  default: () => [],
})

// Um só formulário aberto por vez: `adding` (nova regra) ou `editingId`.
const adding = ref(false)
const editingId = ref<number | null>(null)
function startAdd() {
  editingId.value = null
  adding.value = true
}
function startEdit(r: SourceRule) {
  adding.value = false
  editingId.value = r.id
}
function closeForm() {
  adding.value = false
  editingId.value = null
}
async function onSaved() {
  closeForm()
  await refresh()
}

const togglingId = ref<number | null>(null)
async function toggle(r: SourceRule, on: boolean) {
  togglingId.value = r.id
  try {
    await api.patch<SourceRule>(`/sources/${r.id}`, { is_active: on })
    toast.success(on ? 'Concorrente ativado.' : 'Concorrente desativado.')
    await refresh()
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não foi possível alterar.')
  } finally {
    togglingId.value = null
  }
}

const toDelete = ref<SourceRule | null>(null)
const deleting = ref(false)
async function remove() {
  if (!toDelete.value) return
  deleting.value = true
  try {
    await api.del(`/sources/${toDelete.value.id}`)
    toast.success('Concorrente excluído.')
    if (editingId.value === toDelete.value.id) closeForm()
    toDelete.value = null
    await refresh()
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não foi possível excluir.')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div>
    <AdminPageHeader title="Fontes" subtitle="Empresas e sites que os artigos não podem citar nem linkar. Vale para todos os agentes e fluxos." />

    <div v-if="error" class="notice" role="alert">
      <p>Não foi possível carregar as fontes. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <p v-else-if="status === 'pending' && !data.length" class="muted" role="status">Carregando…</p>

    <AdminCard v-else title="Fontes bloqueadas" data-section="blocked">
      <template #actions>
        <button type="button" class="btn btn-sm" :disabled="adding" @click="startAdd"><AppIcon name="plus" :size="16" />Adicionar</button>
      </template>
      <p class="muted hint">Nunca citados nem linkados nos artigos</p>

      <div v-if="adding" class="form-box">
        <AdminSourceForm @saved="onSaved" @cancel="closeForm" />
      </div>

      <ul v-if="data.length" class="list">
        <li v-for="r in data" :key="r.id" class="item" :class="{ off: !r.is_active }" :data-source="r.id">
          <div v-if="editingId === r.id" class="form-box wide"><AdminSourceForm :item="r" @saved="onSaved" @cancel="closeForm" /></div>
          <template v-else>
            <div class="info">
              <strong class="name">{{ r.name }}</strong>
              <ul class="chips" aria-label="Domínios">
                <li v-for="d in r.domains" :key="d" class="chip">{{ d }}</li>
              </ul>
              <p v-if="r.aliases.length" class="muted aliases">Aliases: {{ r.aliases.join(', ') }}</p>
            </div>
            <div class="actions">
              <AdminToggle :model-value="r.is_active" :label="r.is_active ? 'Ativo' : 'Inativo'" :disabled="togglingId === r.id" @update:model-value="(v: boolean) => toggle(r, v)" />
              <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Editar ${r.name}`" @click="startEdit(r)"><AppIcon name="pencil" :size="16" />Editar</button>
              <button type="button" class="btn btn-ghost btn-sm danger" :aria-label="`Excluir ${r.name}`" @click="toDelete = r"><AppIcon name="trash" :size="16" />Excluir</button>
            </div>
          </template>
        </li>
      </ul>
      <AdminEmptyState v-else-if="!adding" title="Nenhum concorrente bloqueado" description="Use o botão Adicionar." icon="ban" />
    </AdminCard>

    <AdminConfirmDialog :open="!!toDelete" title="Excluir concorrente?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove" @cancel="toDelete = null" @update:open="(o) => !o && (toDelete = null)">
      <template v-if="toDelete">“{{ toDelete.name }}” deixa de ser bloqueado nos próximos artigos. Esta ação não pode ser desfeita.</template>
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.hint { margin: 0 0 12px; font-size: 13px; }
.muted { color: var(--muted); }
.form-box { margin: 0 0 16px; padding: 16px; border: 1px solid var(--line); border-radius: var(--a-radius); }
.form-box.wide { flex: 1 1 100%; margin: 0; }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--a-radius); }
.item.off .info { opacity: 0.6; }
.info { display: grid; gap: 6px; min-width: 0; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 0; padding: 0; }
.chip { padding: 3px 10px; border-radius: 999px; background: var(--mint); color: var(--forest); font-size: 13px; font-weight: 600; }
.aliases { margin: 0; font-size: 13px; }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.danger { color: var(--a-danger); }
.notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: var(--a-radius); background: var(--a-danger-bg); color: var(--a-danger); }
</style>
