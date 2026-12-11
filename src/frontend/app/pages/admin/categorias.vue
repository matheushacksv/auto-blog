<script setup lang="ts">
import type { Category } from '~~/shared/types/api'
import type { CategoryWithCount } from '~~/shared/types/content'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Categorias' })

const api = useAdminApi()
const toast = useToast()
const { data, status, error, refresh } = await useAsyncData('admin-categories', () => api.get<CategoryWithCount[]>('/categories'), {
  server: false,
  default: () => [],
})

const columns: AdminColumn[] = [
  { key: 'name', label: 'Nome' },
  { key: 'slug', label: 'Slug' },
  { key: 'description', label: 'Descrição' },
  { key: 'article_count', label: 'Artigos', align: 'right' },
]

// Um só formulário serve para criar e para editar (`editing` guarda a categoria em edição).
const editing = ref<CategoryWithCount | null>(null)
const form = reactive({ name: '', description: '', slug: '' })
const busy = ref(false)
const { errors, clear, apply } = useFormErrors(['name', 'description', 'slug'])
const nameInput = ref<{ focus: () => void }>()

function startEdit(c: CategoryWithCount) {
  editing.value = c
  Object.assign(form, { name: c.name, description: c.description, slug: c.slug })
  clear()
  nextTick(() => nameInput.value?.focus())
}
function reset() {
  editing.value = null
  Object.assign(form, { name: '', description: '', slug: '' })
  clear()
}

async function submit() {
  clear()
  if (!form.name.trim()) {
    errors.value = { name: 'Informe o nome.' }
    return
  }
  busy.value = true
  try {
    if (editing.value) {
      const c = editing.value
      const body: Record<string, string> = {}
      if (form.name.trim() !== c.name) body.name = form.name.trim()
      if (form.description.trim() !== c.description) body.description = form.description.trim()
      if (form.slug.trim() && form.slug.trim() !== c.slug) body.slug = form.slug.trim()
      if (!Object.keys(body).length) return void reset()
      await api.patch<Category>(`/categories/${c.slug}`, body)
      toast.success('Categoria atualizada.')
    } else {
      await api.post<Category>('/categories', { name: form.name.trim(), description: form.description.trim() })
      toast.success('Categoria criada.')
    }
    reset()
    await refresh()
  } catch (e) {
    apply(e)
  } finally {
    busy.value = false
  }
}

const toDelete = ref<CategoryWithCount | null>(null)
const deleting = ref(false)
async function remove() {
  if (!toDelete.value) return
  deleting.value = true
  try {
    await api.del(`/categories/${toDelete.value.slug}`)
    toast.success('Categoria excluída.')
    if (editing.value?.id === toDelete.value.id) reset()
    toDelete.value = null
    await refresh()
  } catch (e) {
    apply(e)
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div>
    <AdminPageHeader title="Categorias" subtitle="Organizam os artigos no blog e os agentes de IA." />

    <AdminCard :title="editing ? `Editar “${editing.name}”` : 'Nova categoria'" class="form-card">
      <form class="form" novalidate @submit.prevent="submit">
        <AdminField label="Nome" required :error="errors.name">
          <AdminInput ref="nameInput" v-model="form.name" :maxlength="80" @update:model-value="clear('name')" />
        </AdminField>
        <AdminField label="Descrição" :error="errors.description" hint="Opcional. Aparece na página da categoria.">
          <AdminInput v-model="form.description" />
        </AdminField>
        <AdminField v-if="editing" label="Slug" :error="errors.slug" hint="Mudar o slug quebra os links antigos da categoria.">
          <AdminInput v-model="form.slug" @update:model-value="clear('slug')" />
        </AdminField>
        <div class="buttons">
          <button type="submit" class="btn btn-sm" :disabled="busy">{{ busy ? 'Salvando…' : editing ? 'Salvar' : 'Criar categoria' }}</button>
          <button v-if="editing" type="button" class="btn btn-ghost btn-sm" @click="reset">Cancelar</button>
        </div>
      </form>
    </AdminCard>

    <div v-if="error" class="notice" role="alert">
      <p>Não foi possível carregar as categorias. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <AdminDataTable v-else :columns="columns" :rows="data" :loading="status === 'pending' && !data.length" caption="Categorias">
      <template #cell-name="{ row }"><strong>{{ row.name }}</strong></template>
      <template #cell-slug="{ row }"><code>{{ row.slug }}</code></template>
      <template #cell-description="{ row }">{{ row.description || '—' }}</template>
      <template #actions="{ row }">
        <div class="row-actions">
          <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Editar ${row.name}`" @click="startEdit(row)"><AppIcon name="pencil" :size="16" />Editar</button>
          <button type="button" class="btn btn-ghost btn-sm danger" :aria-label="`Excluir ${row.name}`" @click="toDelete = row"><AppIcon name="trash" :size="16" />Excluir</button>
        </div>
      </template>
      <template #empty>
        <AdminEmptyState title="Nenhuma categoria ainda" description="Crie a primeira no formulário acima." icon="tag" />
      </template>
    </AdminDataTable>

    <AdminConfirmDialog :open="!!toDelete" title="Excluir categoria?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove" @cancel="toDelete = null" @update:open="(o) => !o && (toDelete = null)">
      <template v-if="toDelete">
        “{{ toDelete.name }}” será excluída.
        <template v-if="toDelete.article_count"> Os {{ toDelete.article_count }} {{ toDelete.article_count === 1 ? 'artigo dela fica' : 'artigos dela ficam' }} sem categoria; nenhum é apagado.</template>
        <template v-else> Nenhum artigo usa esta categoria.</template>
        Agentes de IA que a usam também ficam sem categoria.
      </template>
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.form-card { margin-bottom: 20px; }
.form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 16px; align-items: start; }
.buttons { grid-column: 1 / -1; display: flex; gap: 10px; }
.row-actions { display: flex; gap: 8px; justify-content: flex-end; }
.danger { color: var(--a-danger); }
code { font-size: 13px; color: var(--muted); }
.notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: var(--a-radius); background: var(--a-danger-bg); color: var(--a-danger); }
@media (max-width: 800px) { .form { grid-template-columns: minmax(0, 1fr); } }
</style>
