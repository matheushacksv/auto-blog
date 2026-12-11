<script setup lang="ts">
import type { Testimonial, TestimonialDetail } from '~~/shared/types/api'
import { formatDateTime } from '~/utils/admin'
import { buildCasePayload, casePath, emptyCaseForm, slugFromTitle, validateCase, type CaseFormState } from '~/utils/admin-content'

/**
 * Editor de case/depoimento (criar e editar). Mesmos padrões do editor de artigo: PATCH só com o
 * que mudou, erros por campo, Ctrl/Cmd+S e aviso de alterações não salvas. À direita, o card como
 * aparece na home.
 */
const props = defineProps<{ item?: TestimonialDetail }>()

const api = useAdminApi()
const toast = useToast()
const absoluteUrl = useAbsoluteUrl()
const isNew = !props.item

function fromItem(t: TestimonialDetail): CaseFormState {
  return {
    customer_name: t.customer_name,
    role: t.role,
    company: t.company,
    photo_url: t.photo_url ?? '',
    quote: t.quote,
    highlight: t.highlight,
    highlight_label: t.highlight_label,
    title: t.title,
    slug: t.slug,
    cover_image_url: t.cover_image_url ?? '',
    content: t.content,
    status: t.status,
    position: t.position,
  }
}

const saved = ref<TestimonialDetail | undefined>(props.item)
const baseline = ref<CaseFormState>(props.item ? fromItem(props.item) : emptyCaseForm())
const form = reactive<CaseFormState>({ ...baseline.value })
const slugTouched = ref(!isNew)
const saving = ref(false)
const deleting = ref(false)
const askDelete = ref(false)

const { errors, clear, apply: applyError } = useFormErrors([
  'customer_name', 'role', 'company', 'photo_url', 'quote', 'highlight', 'highlight_label', 'title', 'slug', 'cover_image_url', 'content', 'status', 'position',
])
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(baseline.value))
const { askLeave, stay, leave, allowLeave } = useUnsavedGuard(dirty)

// Sem slug digitado, o backend usa "cliente + empresa": a sugestão segue a mesma regra.
watch(() => [form.customer_name, form.company], () => {
  if (!slugTouched.value) form.slug = slugFromTitle(`${form.customer_name} ${form.company}`)
})
function onSlug(v: string | number | null) {
  form.slug = String(v ?? '')
  slugTouched.value = form.slug !== ''
  if (!slugTouched.value) form.slug = slugFromTitle(`${form.customer_name} ${form.company}`)
  clear('slug')
}

// O complemento do destaque só faz sentido com o destaque: avisa já, antes de salvar.
const highlightError = computed(() =>
  errors.value.highlight || (form.highlight_label.trim() && !form.highlight.trim() ? 'O complemento só vale com um destaque (ex.: +38%).' : ''),
)
const quoteLen = computed(() => form.quote.trim().length)

const preview = computed<Testimonial>(() => ({
  id: 0,
  customer_name: form.customer_name || 'Nome do cliente',
  role: form.role,
  company: form.company,
  quote: form.quote || 'O depoimento aparece aqui.',
  photo_url: form.photo_url || null,
  highlight: form.highlight,
  highlight_label: form.highlight_label,
  status: form.status,
  position: form.position,
  published_at: null,
  slug: form.slug || 'novo-case',
  title: form.title,
  cover_image_url: form.cover_image_url || null,
  reading_time: 0,
  has_story: !!form.content.trim(),
}))

const live = computed(() => saved.value?.status === 'published')
const publicUrl = computed(() => absoluteUrl(casePath(form.slug || '…')))
const statusOptions = [
  { value: 'draft', label: 'Rascunho' },
  { value: 'published', label: 'Publicado' },
]

async function save(publish = false) {
  if (saving.value) return
  const next: CaseFormState = { ...form, status: publish ? 'published' : form.status }
  clear()
  const local = validateCase(next)
  if (Object.keys(local).length) {
    errors.value = local
    toast.error('Confira os campos destacados.')
    return
  }
  saving.value = true
  const before = saved.value?.status
  try {
    let out: TestimonialDetail
    if (isNew) out = await api.post<TestimonialDetail>('/testimonials', buildCasePayload(next))
    else {
      const payload = buildCasePayload(next, baseline.value)
      if (!Object.keys(payload).length) return void toast.info('Nada para salvar.')
      out = await api.patch<TestimonialDetail>(`/testimonials/${saved.value!.slug}`, payload)
    }
    const slugChanged = out.slug !== saved.value?.slug
    saved.value = out
    baseline.value = fromItem(out)
    Object.assign(form, baseline.value)
    toast.success(isNew ? 'Case criado.' : next.status === 'published' && before !== 'published' ? 'Case publicado.' : 'Alterações salvas.')
    if (isNew || slugChanged) {
      allowLeave()
      await navigateTo(`/admin/cases/${out.slug}`, { replace: isNew })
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
    await api.del(`/testimonials/${saved.value.slug}`)
    allowLeave()
    toast.success('Case excluído.')
    await navigateTo('/admin/cases')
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
    <AdminPageHeader :title="isNew ? 'Novo case' : form.customer_name || 'Case'" :subtitle="isNew ? 'Depoimento de cliente, com história completa opcional.' : undefined">
      <template #actions>
        <NuxtLink to="/admin/cases" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" />Cases</NuxtLink>
        <a v-if="live" :href="casePath(saved!.slug)" class="btn btn-ghost btn-sm" target="_blank" rel="noopener">Ver no blog <span aria-hidden="true">↗</span></a>
        <button v-if="!isNew" type="button" class="btn btn-ghost btn-sm danger" @click="askDelete = true"><AppIcon name="trash" :size="16" />Excluir</button>
        <button v-if="form.status !== 'published'" type="submit" class="btn btn-ghost btn-sm" :disabled="saving">{{ saving ? 'Salvando…' : 'Salvar rascunho' }}</button>
        <button v-if="form.status !== 'published'" type="button" class="btn btn-sm" :disabled="saving" @click="save(true)">Publicar</button>
        <button v-else type="submit" class="btn btn-sm" :disabled="saving">{{ saving ? 'Salvando…' : saved?.status === 'published' ? 'Atualizar' : 'Publicar' }}</button>
      </template>
      <div v-if="!isNew" class="meta">
        <AdminStatusBadge :status="saved?.status ?? 'draft'" />
        <span v-if="dirty" class="dirty">Alterações não salvas</span>
        <span v-else-if="saved" class="muted">Atualizado em {{ formatDateTime(saved.updated_at) }}</span>
      </div>
    </AdminPageHeader>

    <div class="layout">
      <div class="main-col">
        <AdminCard title="Cliente e depoimento">
          <div class="stack">
            <div class="two">
              <AdminField label="Nome do cliente" required :error="errors.customer_name">
                <AdminInput v-model="form.customer_name" :maxlength="120" @update:model-value="clear('customer_name')" />
              </AdminField>
              <AdminField label="Cargo" :error="errors.role">
                <AdminInput v-model="form.role" :maxlength="120" />
              </AdminField>
              <AdminField label="Empresa" :error="errors.company">
                <AdminInput v-model="form.company" :maxlength="120" />
              </AdminField>
            </div>
            <AdminField label="Foto" :error="errors.photo_url">
              <AdminImageUpload v-model="form.photo_url" shape="avatar" :name="form.customer_name" />
            </AdminField>
            <AdminField label="Depoimento" required :error="errors.quote" :hint="`${quoteLen}/600`">
              <AdminTextarea v-model="form.quote" :rows="4" @update:model-value="clear('quote')" />
            </AdminField>
            <div class="two">
              <AdminField label="Destaque" :error="highlightError" hint="Resultado curto, ex.: +38%">
                <AdminInput v-model="form.highlight" :maxlength="40" @update:model-value="clear('highlight')" />
              </AdminField>
              <AdminField label="Complemento do destaque" :error="errors.highlight_label" hint="Ex.: em conversão de propostas">
                <AdminInput v-model="form.highlight_label" :maxlength="80" />
              </AdminField>
            </div>
          </div>
        </AdminCard>

        <AdminCard title="História completa (opcional)">
          <div class="stack">
            <p class="muted">Com história, o card da home vira link para a página do case.</p>
            <AdminField label="Manchete" :error="errors.title">
              <AdminInput v-model="form.title" :maxlength="160" />
            </AdminField>
            <AdminField label="Endereço (slug)" :error="errors.slug" :hint="`Aparece como ${publicUrl}`">
              <AdminInput :model-value="form.slug" @update:model-value="onSlug" />
            </AdminField>
            <AdminField label="Capa" :error="errors.cover_image_url">
              <AdminImageUpload v-model="form.cover_image_url" :slug="form.slug || form.customer_name" />
            </AdminField>
            <AdminField label="Texto da história" :error="errors.content">
              <AdminMarkdownEditor v-model="form.content" :rows="16" />
            </AdminField>
          </div>
        </AdminCard>
      </div>

      <aside class="side-col">
        <AdminCard title="Publicação">
          <div class="stack">
            <AdminField label="Status" :error="errors.status">
              <AdminSelect v-model="form.status" :options="statusOptions" />
            </AdminField>
            <AdminField label="Posição" :error="errors.position" hint="Menor aparece primeiro na home.">
              <AdminInput v-model="form.position" type="number" @update:model-value="clear('position')" />
            </AdminField>
          </div>
        </AdminCard>
        <section class="pv" aria-label="Prévia do card na home">
          <h2 class="pv-h">Como aparece na home</h2>
          <!-- inert: o link do card não é para clicar aqui (levaria embora do editor). -->
          <div inert><TestimonialCard :testimonial="preview" /></div>
        </section>
      </aside>
    </div>

    <AdminConfirmDialog v-model:open="askDelete" title="Excluir case?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove">
      O depoimento de {{ saved?.customer_name }} será excluído de vez. Esta ação não pode ser desfeita.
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
.pv { position: sticky; top: 20px; }
.pv-h { margin-bottom: 10px; font-size: 13px; font-weight: 650; color: var(--muted); }
@media (max-width: 1100px) { .layout { grid-template-columns: minmax(0, 1fr); } .pv { position: static; } }
</style>
