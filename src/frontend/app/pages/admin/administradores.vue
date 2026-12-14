<script setup lang="ts">
import type { Administrator, AdminUser } from '~~/shared/types/admin'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Administradores' })

const api = useAdminApi()
const toast = useToast()
const user = useState<AdminUser | null>('adminUser', () => null)
const canManage = computed(() => user.value?.is_superuser === true)
const { data, status, error, refresh } = useAsyncData(
  () => `admin-accounts-${user.value?.id ?? 'guest'}`,
  () => canManage.value ? api.get<Administrator[]>('/admin/administrators') : Promise.resolve([]),
  { server: false },
)

const columns: AdminColumn[] = [
  { key: 'name', label: 'Nome' },
  { key: 'email', label: 'E-mail' },
  { key: 'role', label: 'Acesso' },
  { key: 'status', label: 'Situação' },
  { key: 'joined_at', label: 'Cadastro' },
]

const showForm = ref(false)
const nameInput = ref<{ focus: () => void } | null>(null)
const saving = ref(false)
const form = reactive({ name: '', email: '', password: '', repeat_password: '' })
const fields = ref<Record<string, string>>({})
const formError = ref('')

type AccessAction = 'deactivate' | 'reactivate' | 'promote' | 'demote'
const accessLabels = {
  deactivate: { button: 'Desativar', title: 'Desativar administrador?', success: 'Administrador desativado.' },
  reactivate: { button: 'Reativar', title: 'Reativar administrador?', success: 'Administrador reativado.' },
  promote: { button: 'Tornar superusuário', title: 'Conceder acesso de superusuário?', success: 'Acesso de superusuário concedido.' },
  demote: { button: 'Remover superusuário', title: 'Remover acesso de superusuário?', success: 'Acesso de superusuário removido.' },
} satisfies Record<AccessAction, { button: string; title: string; success: string }>
const pendingAction = ref<{ account: Administrator; action: AccessAction } | null>(null)
const changingAccess = ref(false)
const accessError = ref('')
const resetLink = ref('')
const generatingLink = ref(false)
async function copyResetLink() {
  try {
    await navigator.clipboard.writeText(resetLink.value)
    toast.success('Link copiado.')
  } catch {
    accessError.value = 'Não foi possível copiar. Selecione e copie o link.'
  }
}
async function createResetLink(account: Administrator) {
  if (generatingLink.value) return
  accessError.value = ''
  resetLink.value = ''
  generatingLink.value = true
  try {
    const data = await api.post<{ uid: string; token: string }>(`/admin/administrators/${account.id}/reset-link`)
    resetLink.value = `${window.location.origin}/admin/redefinir-senha#${encodeURIComponent(data.uid)}/${encodeURIComponent(data.token)}`
  } catch (err) {
    accessError.value = err instanceof Error ? err.message : 'Não foi possível gerar o link.'
  } finally {
    generatingLink.value = false
  }
}
const accessDialog = computed({
  get: () => pendingAction.value !== null,
  set: (open) => { if (!open) pendingAction.value = null },
})

function confirmAccess(account: Administrator, action: AccessAction) {
  accessError.value = ''
  pendingAction.value = { account, action }
}

async function changeAccess() {
  const pending = pendingAction.value
  if (!pending || changingAccess.value) return
  accessError.value = ''
  changingAccess.value = true
  try {
    const { account, action } = pending
    const updated = await api.patch<Administrator>(`/admin/administrators/${account.id}`, { action })
    data.value = data.value?.map(row => row.id === updated.id ? updated : row)
    pendingAction.value = null
    toast.success(accessLabels[action].success)
  } catch (err) {
    accessError.value = err instanceof Error ? err.message : 'Não foi possível alterar o acesso.'
  } finally {
    changingAccess.value = false
  }
}

function toggleForm(open: boolean) {
  showForm.value = open
  Object.assign(form, { name: '', email: '', password: '', repeat_password: '' })
  fields.value = {}
  formError.value = ''
  if (open) nextTick(() => nameInput.value?.focus())
}

async function createAdministrator() {
  if (saving.value) return
  formError.value = ''
  fields.value = {}
  if (form.password !== form.repeat_password) {
    fields.value = { repeat_password: 'As senhas precisam ser iguais.' }
    return
  }

  saving.value = true
  try {
    await api.post<Administrator>('/admin/administrators', { ...form, email: form.email.trim() })
    toggleForm(false)
    toast.success('Administrador cadastrado.')
    await refresh()
  } catch (err) {
    if (err instanceof AdminApiError) fields.value = err.fields
    formError.value = err instanceof Error ? err.message : 'Não foi possível cadastrar o administrador.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <AdminPageHeader title="Administradores" subtitle="Consulte quem tem acesso ao painel e cadastre sua equipe.">
      <template v-if="canManage && !showForm" #actions>
        <button class="btn btn-sm" type="button" @click="toggleForm(true)">
          <AppIcon name="plus" :size="16" /> Novo administrador
        </button>
      </template>
    </AdminPageHeader>

    <p v-if="!canManage" class="notice" role="alert">Apenas superusuários podem gerenciar administradores.</p>
    <template v-else>
      <div v-if="resetLink" class="create-card notice">
        <p>Link válido por uma hora. Envie somente à pessoa responsável pela conta.</p>
        <input readonly :value="resetLink" aria-label="Link de redefinição" @focus="($event.target as HTMLInputElement).select()">
        <button type="button" class="btn btn-sm" @click="copyResetLink">Copiar link</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="resetLink = ''">Fechar</button>
      </div>
      <p v-if="accessError && !pendingAction" class="notice" role="alert">{{ accessError }}</p>
      <AdminCard v-if="showForm" title="Novo administrador" class="create-card">
        <form class="create-form" :aria-busy="saving" @submit.prevent="createAdministrator">
          <p class="hint">Esta conta pode usar o painel. Apenas superusuários gerenciam acessos.</p>
          <p v-if="formError && !Object.keys(fields).length" class="notice" role="alert">{{ formError }}</p>
          <div class="fields">
            <AdminField label="Nome" :error="fields.name">
              <AdminInput ref="nameInput" v-model="form.name" :maxlength="100" autocomplete="off" :disabled="saving" />
            </AdminField>
            <AdminField label="E-mail" required :error="fields.email">
              <AdminInput v-model="form.email" type="email" :maxlength="254" autocomplete="off" :disabled="saving" />
            </AdminField>
            <AdminField label="Senha inicial" required hint="Use pelo menos 8 caracteres e evite palavras comuns." :error="fields.password">
              <AdminInput v-model="form.password" type="password" :maxlength="128" autocomplete="new-password" :disabled="saving" />
            </AdminField>
            <AdminField label="Confirme a senha" required :error="fields.repeat_password">
              <AdminInput v-model="form.repeat_password" type="password" :maxlength="128" autocomplete="new-password" :disabled="saving" />
            </AdminField>
          </div>
          <div class="actions">
            <button class="btn btn-sm" type="submit" :disabled="saving">{{ saving ? 'Salvando…' : 'Criar administrador' }}</button>
            <button class="btn btn-ghost btn-sm" type="button" :disabled="saving" @click="toggleForm(false)">Cancelar</button>
          </div>
        </form>
      </AdminCard>

      <AdminCard title="Contas com acesso ao painel" flush>
        <div v-if="error" class="notice" role="alert">
          <p>{{ error.message }}</p>
          <button class="btn btn-ghost btn-sm" type="button" @click="refresh()">Tentar de novo</button>
        </div>
        <AdminDataTable v-else :columns="columns" :rows="data ?? []" :loading="status === 'pending'" caption="Administradores">
          <template #cell-name="{ row }">{{ row.name || '—' }}</template>
          <template #cell-role="{ row }">{{ row.is_superuser ? 'Superusuário' : 'Administrador' }}</template>
          <template #cell-status="{ row }">
            <AdminStatusBadge :status="row.is_active ? 'active' : 'inactive'" :label="row.is_active ? 'Ativo' : 'Inativo'" />
          </template>
          <template #cell-joined_at="{ row }">{{ formatDateTime(row.joined_at) }}</template>
          <template #actions="{ row }">
            <div v-if="row.id !== user?.id" class="row-actions" role="group" :aria-label="`Ações para ${row.email}`">
              <button v-if="row.is_active" class="btn btn-ghost btn-sm" type="button" :disabled="generatingLink" @click="createResetLink(row)">Gerar link de senha</button>
              <button v-if="row.is_active && !row.is_superuser" class="btn btn-ghost btn-sm" type="button" @click="confirmAccess(row, 'promote')">
                {{ accessLabels.promote.button }}
              </button>
              <button v-if="row.is_superuser" class="btn btn-ghost btn-sm" type="button" @click="confirmAccess(row, 'demote')">
                {{ accessLabels.demote.button }}
              </button>
              <button v-if="row.is_active" class="btn btn-ghost btn-sm" type="button" @click="confirmAccess(row, 'deactivate')">
                {{ accessLabels.deactivate.button }}
              </button>
              <button v-else class="btn btn-ghost btn-sm" type="button" @click="confirmAccess(row, 'reactivate')">
                {{ accessLabels.reactivate.button }}
              </button>
            </div>
            <span v-else class="hint">Sua conta</span>
          </template>
          <template #empty><AdminEmptyState title="Nenhum administrador cadastrado" icon="key-round" /></template>
        </AdminDataTable>
      </AdminCard>

      <AdminConfirmDialog
        v-model:open="accessDialog"
        :title="pendingAction ? accessLabels[pendingAction.action].title : ''"
        :confirm-label="pendingAction ? accessLabels[pendingAction.action].button : 'Confirmar'"
        :destructive="pendingAction?.action !== 'reactivate'"
        :loading="changingAccess"
        @confirm="changeAccess"
      >
        <template v-if="pendingAction">
          <p class="account-email"><strong>{{ pendingAction.account.email }}</strong></p>
          <p v-if="pendingAction.action === 'deactivate'">A conta perde acesso ao painel e as sessões abertas são encerradas.</p>
          <p v-else-if="pendingAction.action === 'reactivate'">
            A conta pode entrar novamente com a senha cadastrada.
            <template v-if="pendingAction.account.is_superuser">O acesso de superusuário será restaurado.</template>
          </p>
          <p v-else-if="pendingAction.action === 'promote'">A conta poderá gerenciar outros administradores. A pessoa precisa entrar novamente para usar esse acesso.</p>
          <p v-else>A conta deixará de gerenciar administradores. As sessões abertas serão encerradas.</p>
          <p v-if="accessError" class="notice" role="alert">{{ accessError }}</p>
        </template>
      </AdminConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.create-card { margin-bottom: 20px; }
.create-form { display: grid; gap: 16px; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 12px 16px; }
.fields :deep(.a-control) { min-width: 0; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.row-actions { display: flex; justify-content: flex-end; gap: 4px; }
.account-email { overflow-wrap: anywhere; }
.hint { margin: 0; color: var(--muted); font-size: 13px; }
.notice { margin: 0; padding: 12px 16px; color: var(--a-danger); background: var(--a-danger-bg); }
.create-form .notice { padding: 8px 12px; border-radius: var(--radius); }
@media (max-width: 760px) {
  .row-actions { flex-direction: column; align-items: flex-end; }
}
</style>
