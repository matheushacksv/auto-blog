<script setup lang="ts">
import type { Persona } from '~~/shared/types/personas'
import type { CategoryWithCount } from '~~/shared/types/content'
import { formatDateTime } from '~/utils/admin'
import {
  buildPersonaPayload, DEFAULT_AVATAR_FOCUS, deletePersonaWarning, emptyPersonaForm, personaSlugFromName, personaToForm, PERSONA_BIO_MAX,
  validatePersona, type PersonaFormState,
} from '~/utils/personas'

/**
 * Formulário de persona (criar e editar). Mesmos padrões do editor de case: PATCH só com o que
 * mudou, erros por campo, Ctrl/Cmd+S e aviso de alterações não salvas.
 */
const props = defineProps<{ item?: Persona }>()

const api = useAdminApi()
const toast = useToast()
const isNew = !props.item

const saved = ref<Persona | undefined>(props.item)
const baseline = ref<PersonaFormState>(props.item ? personaToForm(props.item) : emptyPersonaForm())
const form = reactive<PersonaFormState>({ ...baseline.value, category_ids: [...baseline.value.category_ids], avatar_focus: { ...baseline.value.avatar_focus } })
const slugTouched = ref(!isNew)
const saving = ref(false)
const deleting = ref(false)
const askDelete = ref(false)

const { errors, clear, apply: applyError } = useFormErrors(['name', 'slug', 'role', 'bio', 'avatar_url', 'avatar_focus', 'linkedin_url', 'category_ids', 'is_active'])
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(baseline.value))
const { askLeave, stay, leave, allowLeave } = useUnsavedGuard(dirty)

const { data: categories } = await useAsyncData('admin-persona-categories', () => api.get<CategoryWithCount[]>('/categories').catch(() => []), {
  server: false,
  default: () => [],
})

watch(() => form.name, (n) => {
  if (!slugTouched.value) form.slug = personaSlugFromName(n)
})
function onSlug(v: string | number | null) {
  form.slug = String(v ?? '')
  slugTouched.value = form.slug !== ''
  if (!slugTouched.value) form.slug = personaSlugFromName(form.name)
  clear('slug')
}
/** Foto nova (ou removida) volta ao enquadramento padrão. */
function onAvatar(url: string) {
  if (url === form.avatar_url) return
  form.avatar_url = url
  form.avatar_focus = { ...DEFAULT_AVATAR_FOCUS }
  clear('avatar_url')
}
function toggleCategory(id: number, on: boolean) {
  form.category_ids = on ? [...form.category_ids, id] : form.category_ids.filter((x) => x !== id)
  clear('category_ids')
}
const bioLen = computed(() => form.bio.trim().length)
const bioHint = computed(() => `${bioLen.value}/${PERSONA_BIO_MAX}`)

async function save() {
  if (saving.value) return
  clear()
  const local = validatePersona(form)
  if (Object.keys(local).length) {
    errors.value = local
    toast.error('Confira os campos destacados.')
    return
  }
  saving.value = true
  try {
    let out: Persona
    if (isNew) out = await api.post<Persona>('/personas', buildPersonaPayload(form))
    else {
      const payload = buildPersonaPayload(form, baseline.value)
      if (!Object.keys(payload).length) return void toast.info('Nada para salvar.')
      out = await api.patch<Persona>(`/personas/${saved.value!.id}`, payload)
    }
    saved.value = out
    baseline.value = personaToForm(out)
    Object.assign(form, baseline.value, { category_ids: [...baseline.value.category_ids], avatar_focus: { ...baseline.value.avatar_focus } })
    toast.success(isNew ? 'Persona criada.' : 'Alterações salvas.')
    if (isNew) {
      allowLeave()
      await navigateTo(`/admin/personas/${out.id}`, { replace: true })
    }
  } catch (e) {
    applyError(e)
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (!saved.value) return
  deleting.value = true
  try {
    await api.del(`/personas/${saved.value.id}`)
    allowLeave()
    toast.success('Persona excluída.')
    await navigateTo('/admin/personas')
  } catch (e) {
    applyError(e)
  } finally {
    deleting.value = false
    askDelete.value = false
  }
}

function onKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    save()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <form novalidate @submit.prevent="save()">
    <AdminPageHeader :title="isNew ? 'Nova persona' : form.name || 'Persona'" :subtitle="isNew ? 'Autor que assina artigos no blog.' : undefined">
      <template #actions>
        <NuxtLink to="/admin/personas" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" />Personas</NuxtLink>
        <button v-if="!isNew" type="button" class="btn btn-ghost btn-sm danger" @click="askDelete = true"><AppIcon name="trash" :size="16" />Excluir</button>
        <button type="submit" class="btn btn-sm" :disabled="saving">{{ saving ? 'Salvando…' : isNew ? 'Criar persona' : 'Salvar' }}</button>
      </template>
      <div v-if="!isNew" class="meta">
        <span v-if="dirty" class="dirty">Alterações não salvas</span>
        <span v-else-if="saved" class="muted">Atualizada em {{ formatDateTime(saved.updated_at) }}</span>
      </div>
    </AdminPageHeader>

    <div class="layout">
      <div class="main-col">
        <AdminCard title="Perfil">
          <div class="stack">
            <AdminField label="Foto" :error="errors.avatar_url" hint="Aparece em círculo. Depois do envio, ajuste o enquadramento.">
              <AdminImageUpload :model-value="form.avatar_url" shape="avatar" :name="form.name" :focus="form.avatar_focus" @update:model-value="onAvatar" />
            </AdminField>
            <AdminField v-if="form.avatar_url" label="Ajustar enquadramento" :error="errors.avatar_focus">
              <AdminAvatarFraming v-model="form.avatar_focus" :src="form.avatar_url" />
            </AdminField>
            <div class="two">
              <AdminField label="Nome" required :error="errors.name">
                <AdminInput v-model="form.name" :maxlength="80" @update:model-value="clear('name')" />
              </AdminField>
              <AdminField label="Endereço (slug)" :error="errors.slug" :hint="`Página em /autores/${form.slug || '…'}`">
                <AdminInput :model-value="form.slug" @update:model-value="onSlug" />
              </AdminField>
            </div>
            <AdminField label="Cargo" :error="errors.role" hint="Ex.: Consultor de vendas">
              <AdminInput v-model="form.role" :maxlength="100" @update:model-value="clear('role')" />
            </AdminField>
            <AdminField label="Bio" :error="errors.bio" :hint="bioHint">
              <AdminTextarea v-model="form.bio" :rows="5" @update:model-value="clear('bio')" />
            </AdminField>
            <AdminField label="LinkedIn" :error="errors.linkedin_url">
              <AdminInput v-model="form.linkedin_url" type="url" placeholder="https://www.linkedin.com/in/…" @update:model-value="clear('linkedin_url')" />
            </AdminField>
          </div>
        </AdminCard>
      </div>

      <aside class="side-col">
        <AdminCard title="Publicação">
          <div class="stack">
            <AdminField label="Ativa" hint="Persona inativa não pode ser escolhida para novos artigos, e a página dela some do blog.">
              <AdminToggle v-model="form.is_active" :label="form.is_active ? 'Ativa' : 'Inativa'" />
            </AdminField>
            <fieldset class="cats">
              <legend>Categorias</legend>
              <p class="muted">{{ form.category_ids.length ? 'Só pode assinar artigos destas categorias.' : 'Todas as categorias' }}</p>
              <p v-if="errors.category_ids" class="err" role="alert">{{ errors.category_ids }}</p>
              <label v-for="c in categories" :key="c.id" class="check">
                <input type="checkbox" :checked="form.category_ids.includes(c.id)" @change="toggleCategory(c.id, ($event.target as HTMLInputElement).checked)">
                <span>{{ c.name }}</span>
              </label>
              <p v-if="!categories.length" class="muted">Nenhuma categoria cadastrada.</p>
            </fieldset>
          </div>
        </AdminCard>
        <AdminCard v-if="saved" title="Uso">
          <p class="muted">{{ saved.article_count === 1 ? '1 artigo assinado' : `${saved.article_count} artigos assinados` }} por esta persona.</p>
        </AdminCard>
      </aside>
    </div>

    <AdminConfirmDialog v-model:open="askDelete" title="Excluir persona?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove">
      {{ saved?.name }} será excluída de vez. {{ deletePersonaWarning(saved?.article_count ?? 0) }} Esta ação não pode ser desfeita.
    </AdminConfirmDialog>
    <AdminConfirmDialog v-model:open="askLeave" title="Sair sem salvar?" confirm-label="Sair sem salvar" cancel-label="Continuar editando" destructive @confirm="leave" @cancel="stay">
      Há alterações que ainda não foram salvas e serão perdidas.
    </AdminConfirmDialog>
  </form>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; margin-top: 20px; }
.main-col, .side-col, .stack { display: grid; gap: 20px; min-width: 0; }
.stack { gap: 16px; }
.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 10px; font-size: 13px; }
.dirty { color: var(--a-warn); font-weight: 600; }
.muted { color: var(--muted); font-size: 13px; }
.btn.danger { color: var(--a-danger); }
.cats { display: grid; gap: 8px; min-width: 0; padding: 0; border: 0; }
.cats legend { padding: 0; margin-bottom: 4px; font-size: 14px; font-weight: 600; }
.check { display: flex; align-items: center; gap: 10px; font-size: 14px; min-height: 28px; }
.check input { width: 18px; height: 18px; accent-color: var(--green); }
.err { font-size: 12.5px; font-weight: 600; color: var(--a-danger); }
@media (max-width: 1100px) { .layout { grid-template-columns: minmax(0, 1fr); } }
</style>
