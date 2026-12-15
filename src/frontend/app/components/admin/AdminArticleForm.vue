<script setup lang="ts">
import type { ArticleDetail, Category, Tag } from '~~/shared/types/api'
import type { CategoryWithCount } from '~~/shared/types/content'
import {
  articlePath, buildArticlePayload, displayStatus, emptyArticleForm, isoToLocalInput, localInputToIso, slugFromTitle,
  type ArticleFormState,
} from '~/utils/admin-content'
import { formatDateTime } from '~/utils/admin'
import { sourceLinks } from '~/utils/article'
import { counterTone, findPhrase } from '~/utils/analysis'
import type { Persona } from '~~/shared/types/personas'
import { compatiblePersonas, personaAllowsCategory } from '~/utils/personas'
import type { ArticleVersionItem } from '~~/shared/types/versions'
import type { PanelTab } from '~/components/admin/AdminArticlePanel.vue'

/**
 * Editor de artigo (criar e editar). Sem `article` cria; com `article` edita e envia só o que
 * mudou (PATCH). Cuida de salvar, excluir, erros por campo, Ctrl/Cmd+S e do aviso de alterações
 * não salvas.
 */
const props = defineProps<{ article?: ArticleDetail }>()

const api = useAdminApi()
const toast = useToast()
const absoluteUrl = useAbsoluteUrl()
const isNew = !props.article

function fromArticle(a: ArticleDetail): ArticleFormState {
  return {
    title: a.title,
    slug: a.slug,
    excerpt: a.excerpt,
    meta_description: a.meta_description,
    cover_image_url: a.cover_image_url ?? '',
    category_id: a.category?.id ?? null,
    persona_id: a.persona?.id ?? null,
    tags: a.tags.map((t) => t.name),
    status: a.status,
    published_at: isoToLocalInput(a.published_at),
    content: a.content,
  }
}

const saved = ref<ArticleDetail | undefined>(props.article)
const baseline = ref<ArticleFormState>(props.article ? fromArticle(props.article) : emptyArticleForm())
const form = reactive<ArticleFormState>({ ...baseline.value, tags: [...baseline.value.tags] })
// Slug acompanha o título até o editor mexer nele (artigo existente já tem endereço próprio).
const slugTouched = ref(!isNew)
const saving = ref(false)
const deleting = ref(false)
const askDelete = ref(false)

const { errors, clear, apply: applyError } = useFormErrors([
  'title', 'slug', 'excerpt', 'meta_description', 'cover_image_url', 'category_id', 'persona_id', 'tags', 'status', 'published_at', 'content',
])

// ---------- painel Prévia/Análise ----------
// Abaixo de 1200 px o painel vira abas acima do editor (Escrever, Prévia e Análise).
const narrow = useNarrowScreen(1200)
const panelTab = ref<PanelTab>(narrow.value ? 'write' : 'preview')
watch(narrow, (n) => {
  if (n) panelTab.value = 'write'
  else if (panelTab.value === 'write') panelTab.value = 'preview'
})
const showForm = computed(() => !narrow.value || panelTab.value === 'write')
const editor = ref<{ select: (start: number, end: number) => void }>()
async function selectPhrase(phrase: string) {
  const at = findPhrase(form.content, phrase)
  if (!at) return void toast.info('Esse trecho não está mais no texto.')
  if (narrow.value) {
    panelTab.value = 'write'
    await nextTick()
  }
  editor.value?.select(at.start, at.end)
}
const titleTone = computed(() => counterTone(form.title.length, 30, 60))
const metaTone = computed(() => counterTone(form.meta_description.length, 120, 155))

const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(baseline.value))
const { askLeave, stay, leave, allowLeave } = useUnsavedGuard(dirty)

watch(() => form.title, (t) => {
  if (!slugTouched.value) form.slug = slugFromTitle(t)
})
function onSlug(v: string | number | null) {
  form.slug = String(v ?? '')
  slugTouched.value = form.slug !== ''
  if (!slugTouched.value) form.slug = slugFromTitle(form.title)
  clear('slug')
}

// ---------- categorias e tags ----------
const { data: categories } = await useAsyncData('admin-form-categories', () => api.get<CategoryWithCount[]>('/categories'), {
  server: false,
  default: () => [],
})
const { data: allTags } = await useAsyncData('admin-form-tags', () => api.get<Tag[]>('/tags').catch(() => []), { server: false, default: () => [] })
const categoryOptions = computed(() => categories.value.map((c) => ({ value: c.id, label: c.name })))
const tagSuggestions = computed(() => allTags.value.filter((t) => !form.tags.some((x) => x.toLowerCase() === t.name.toLowerCase())).slice(0, 8))

// ---------- persona (assinatura) ----------
// Sem o endpoint (backend antigo) o select fica só com "Usuário".
const { data: personas } = await useAsyncData('admin-form-personas', () => api.get<Persona[]>('/personas').catch(() => [] as Persona[]), {
  server: false,
  default: () => [] as Persona[],
})
const selectedPersona = computed(() => personas.value.find((p) => p.id === form.persona_id) ?? null)
const personaOptions = computed(() => {
  const opts = compatiblePersonas(personas.value, form.category_id).map((p) => ({ value: p.id, label: p.name }))
  const current = selectedPersona.value
  // A persona atual segue visível mesmo incompatível, para o aviso fazer sentido.
  if (current && !opts.some((o) => o.value === current.id)) opts.push({ value: current.id, label: current.name })
  // Lista indisponível: ao menos a persona já gravada no artigo continua selecionável.
  const stored = saved.value?.persona
  if (!current && stored && stored.id === form.persona_id) opts.push({ value: stored.id, label: stored.name })
  return opts
})
/** Persona escolhida que o backend recusaria: categoria incompatível, ou inativa e recém-escolhida. */
const personaProblem = computed(() => {
  const p = selectedPersona.value
  if (!p) return ''
  if (!personaAllowsCategory(p, form.category_id)) {
    return form.category_id == null
      ? `${p.name} só assina categorias específicas. Escolha uma categoria ou outra assinatura.`
      : `${p.name} não assina esta categoria. Escolha outra persona ou "Usuário (padrão)".`
  }
  if (!p.is_active && p.id !== baseline.value.persona_id) return `${p.name} está inativa.`
  return ''
})

const creatingCategory = ref(false)
const newCategory = ref('')
const categoryError = ref('')
const categoryBusy = ref(false)
async function createCategory() {
  const name = newCategory.value.trim()
  if (!name) return void (categoryError.value = 'Informe o nome da categoria.')
  categoryBusy.value = true
  categoryError.value = ''
  try {
    const c = await api.post<Category>('/categories', { name, description: '' })
    categories.value = [...categories.value, { ...c, article_count: 0 }]
    form.category_id = c.id
    creatingCategory.value = false
    newCategory.value = ''
  } catch (e) {
    categoryError.value = e instanceof Error ? e.message : 'Não foi possível criar.'
  } finally {
    categoryBusy.value = false
  }
}

// ---------- histórico de versões ----------
const versions = ref<ArticleVersionItem[]>([])
const historyOpen = ref(false)
async function loadVersions() {
  if (isNew || !saved.value) return
  try {
    versions.value = await api.get<ArticleVersionItem[]>(`/articles/${saved.value.slug}/versions`)
  } catch {
    // Histórico é acessório: sem ele o editor continua funcionando.
  }
}
onMounted(loadVersions)
function onRestored(out: ArticleDetail) {
  saved.value = out
  baseline.value = fromArticle(out)
  Object.assign(form, { ...baseline.value, tags: [...baseline.value.tags] })
  loadVersions()
}

// ---------- estado derivado ----------
const publishIso = computed(() => localInputToIso(form.published_at))
const isFuture = computed(() => !!publishIso.value && new Date(publishIso.value).getTime() > Date.now())
const wasPublished = computed(() => saved.value?.status === 'published')
const shown = computed(() => (saved.value ? displayStatus(saved.value.status, saved.value.published_at) : 'draft'))
const live = computed(() => !!saved.value && shown.value === 'published')
const publicUrl = computed(() => absoluteUrl(articlePath(form.slug || '…')))
const primaryLabel = computed(() => (form.status === 'published' && wasPublished.value ? 'Atualizar' : isFuture.value ? 'Agendar' : 'Publicar'))
const secondaryLabel = computed(() => (form.status === 'draft' ? 'Salvar rascunho' : 'Salvar'))
const sources = computed(() => sourceLinks(saved.value?.sources))
const snippetDescription = computed(() => form.meta_description || form.excerpt)

const statusOptions = [
  { value: 'draft', label: 'Rascunho' },
  { value: 'review', label: 'Em revisão' },
  { value: 'published', label: 'Publicado' },
  { value: 'archived', label: 'Arquivado' },
]

async function save(publish = false) {
  if (saving.value) return
  const next: ArticleFormState = { ...form, tags: [...form.tags], status: publish ? 'published' : form.status }
  clear()
  const local: Record<string, string> = {}
  if (!next.title.trim()) local.title = 'Informe o título.'
  if (!next.content.trim()) local.content = 'Escreva o conteúdo do artigo.'
  if (personaProblem.value) local.persona_id = personaProblem.value
  if (Object.keys(local).length) {
    errors.value = local
    toast.error('Confira os campos destacados.')
    return
  }
  saving.value = true
  const before = saved.value?.status
  try {
    let out: ArticleDetail
    if (isNew) out = await api.post<ArticleDetail>('/articles', buildArticlePayload(next))
    else {
      const payload = buildArticlePayload(next, baseline.value)
      if (!Object.keys(payload).length) return void toast.info('Nada para salvar.')
      out = await api.patch<ArticleDetail>(`/articles/${saved.value!.slug}`, payload)
    }
    const slugChanged = out.slug !== saved.value?.slug
    saved.value = out
    baseline.value = fromArticle(out)
    Object.assign(form, { ...baseline.value, tags: [...baseline.value.tags] })
    toast.success(isNew ? 'Artigo criado.' : next.status === 'published' && before !== 'published' ? 'Artigo publicado.' : 'Alterações salvas.')
    if (isNew || slugChanged) {
      allowLeave()
      await navigateTo(`/admin/artigos/${out.slug}`, { replace: isNew })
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
    await api.del(`/articles/${saved.value.slug}`)
    allowLeave()
    toast.success('Artigo excluído.')
    await navigateTo('/admin/artigos')
  } catch (e) {
    applyError(e)
  } finally {
    deleting.value = false
    askDelete.value = false
  }
}

// Ctrl/Cmd+S salva como está, sem o navegador abrir "Salvar página".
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
    <AdminPageHeader :title="isNew ? 'Novo artigo' : form.title || 'Artigo'" :subtitle="isNew ? 'Escreva e publique quando estiver pronto.' : undefined">
      <template #actions>
        <NuxtLink to="/admin/artigos" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" />Artigos</NuxtLink>
        <a v-if="live" :href="articlePath(saved!.slug)" class="btn btn-ghost btn-sm" target="_blank" rel="noopener">Ver no blog <span aria-hidden="true">↗</span></a>
        <button v-if="!isNew" type="button" class="btn btn-ghost btn-sm" data-testid="history-btn" @click="historyOpen = true"><AppIcon name="history" :size="16" />Histórico ({{ versions.length }})</button>
        <button v-if="!isNew" type="button" class="btn btn-ghost btn-sm danger" @click="askDelete = true"><AppIcon name="trash" :size="16" />Excluir</button>
        <button v-if="form.status !== 'published'" type="submit" class="btn btn-ghost btn-sm" :disabled="saving">{{ saving ? 'Salvando…' : secondaryLabel }}</button>
        <button v-if="form.status !== 'published'" type="button" class="btn btn-sm" :disabled="saving" @click="save(true)">{{ primaryLabel }}</button>
        <button v-else type="submit" class="btn btn-sm" :disabled="saving">{{ saving ? 'Salvando…' : primaryLabel }}</button>
      </template>
      <div v-if="!isNew" class="meta">
        <AdminStatusBadge :status="shown" />
        <AdminStatusBadge v-if="saved?.origin === 'ai'" status="ai" label="IA" />
        <span v-if="dirty" class="dirty">Alterações não salvas</span>
        <span v-else-if="saved" class="muted">Atualizado em {{ formatDateTime(saved.updated_at) }}</span>
      </div>
    </AdminPageHeader>

    <div class="editor" :class="{ wide: !narrow }">
      <div class="panel-wrap">
        <AdminArticlePanel
          v-model:tab="panelTab"
          :title="form.title"
          :excerpt="form.excerpt"
          :meta-description="form.meta_description"
          :content="form.content"
          :tags="form.tags"
          :slug="form.slug"
          :include-write="narrow"
          @select-phrase="selectPhrase"
        />
      </div>
      <div v-show="showForm" class="layout">
      <div class="main-col">
        <AdminCard>
          <div class="stack">
            <AdminField label="Título" required :error="errors.title">
              <AdminInput v-model="form.title" :maxlength="200" @update:model-value="clear('title')" />
              <span class="counter" :data-tone="titleTone" data-testid="title-counter">{{ form.title.length }}/60</span>
            </AdminField>
            <AdminField label="Endereço (slug)" :error="errors.slug" :hint="`Aparece como ${publicUrl}`">
              <AdminInput :model-value="form.slug" @update:model-value="onSlug" />
            </AdminField>
            <p v-if="!isNew && wasPublished && form.slug !== saved?.slug" class="warn" role="status">
              Mudar o endereço de um artigo publicado quebra os links já compartilhados.
            </p>
            <AdminField label="Resumo" :error="errors.excerpt" :hint="`${form.excerpt.length}/300. Vazio: o blog gera a partir do texto.`">
              <AdminTextarea v-model="form.excerpt" :rows="3" :maxlength="300" @update:model-value="clear('excerpt')" />
            </AdminField>
            <AdminField label="Descrição para o Google" :error="errors.meta_description" hint="Vazio: usa o resumo.">
              <AdminTextarea v-model="form.meta_description" :rows="2" :maxlength="160" @update:model-value="clear('meta_description')" />
              <span class="counter" :data-tone="metaTone" data-testid="meta-counter">{{ form.meta_description.length }}/155</span>
            </AdminField>
            <div class="snippet" aria-label="Prévia no Google">
              <span class="s-url">{{ publicUrl }}</span>
              <span class="s-title">{{ (form.title || 'Título do artigo').slice(0, 60) }}</span>
              <span class="s-desc">{{ snippetDescription || 'A descrição aparece aqui.' }}</span>
            </div>
          </div>
        </AdminCard>

        <AdminCard title="Conteúdo">
          <AdminField label="Texto do artigo" required :error="errors.content">
            <AdminMarkdownEditor ref="editor" v-model="form.content" :preview="false" :rows="30" tall @update:model-value="clear('content')" />
          </AdminField>
        </AdminCard>
      </div>

      <aside class="side-col">
        <AdminCard title="Publicação">
          <div class="stack">
            <AdminField label="Status" :error="errors.status">
              <AdminSelect v-model="form.status" :options="statusOptions" />
            </AdminField>
            <AdminField
              label="Data de publicação (horário de Brasília)"
              :error="errors.published_at"
              :hint="isFuture ? 'Data futura: o artigo fica agendado e só aparece no blog nessa data.' : 'Vazio: publica na hora. Só vale com status Publicado.'"
            >
              <AdminInput v-model="form.published_at" type="datetime-local" @update:model-value="clear('published_at')" />
            </AdminField>
            <p v-if="form.status === 'published' && isFuture" class="note" role="status">Agendado: ainda não é público.</p>
          </div>
        </AdminCard>

        <AdminCard v-if="saved?.origin === 'ai'" title="Gerado por IA">
          <p class="ai-note">Gerado por IA — revise antes de publicar.</p>
          <template v-if="sources.length">
            <h3 class="h3">Fontes consultadas</h3>
            <ul class="sources">
              <li v-for="s in sources" :key="s.url"><a :href="s.url" target="_blank" rel="noopener noreferrer">{{ s.host }}</a></li>
            </ul>
          </template>
          <p v-else class="muted">O agente não registrou fontes.</p>
        </AdminCard>

        <AdminCard title="Organização">
          <div class="stack">
            <AdminField label="Categoria" :error="errors.category_id">
              <AdminSelect v-model="form.category_id" :options="categoryOptions" placeholder="Sem categoria" />
            </AdminField>
            <div v-if="creatingCategory" class="inline-new">
              <label for="new-cat" class="sr-only">Nome da nova categoria</label>
              <input id="new-cat" v-model="newCategory" class="a-control" placeholder="Nome da nova categoria" :aria-invalid="categoryError ? 'true' : undefined" @keydown.enter.prevent="createCategory">
              <div class="row">
                <button type="button" class="btn btn-sm" :disabled="categoryBusy" @click="createCategory">Criar e selecionar</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="creatingCategory = false">Cancelar</button>
              </div>
              <p v-if="categoryError" class="err" role="alert">{{ categoryError }}</p>
            </div>
            <button v-else type="button" class="linkbtn" @click="creatingCategory = true"><AppIcon name="plus" :size="14" />Nova categoria</button>

            <AdminField label="Assinado por" :error="errors.persona_id || personaProblem" hint="Quem aparece como autor no blog.">
              <AdminSelect v-model="form.persona_id" :options="personaOptions" placeholder="Usuário (padrão)" @update:model-value="clear('persona_id')" />
            </AdminField>

            <AdminField label="Tags" :error="errors.tags" hint="Até 10. Enter ou vírgula adiciona.">
              <AdminTagsInput v-model="form.tags" :max="10" placeholder="Digite uma tag" />
            </AdminField>
            <div v-if="tagSuggestions.length && form.tags.length < 10" class="sugg" aria-label="Tags existentes">
              <button v-for="t in tagSuggestions" :key="t.id" type="button" class="chip" @click="form.tags = [...form.tags, t.name]">+ {{ t.name }}</button>
            </div>
          </div>
        </AdminCard>

        <AdminCard title="Capa">
          <AdminField label="Imagem de capa" :error="errors.cover_image_url">
            <AdminImageUpload v-model="form.cover_image_url" :slug="form.slug || form.title" @update:model-value="clear('cover_image_url')" />
          </AdminField>
        </AdminCard>
      </aside>
      </div>
    </div>

    <AdminArticleVersions v-if="!isNew && saved" v-model:open="historyOpen" :slug="saved.slug" :versions="versions" :dirty="dirty" @restored="onRestored" />
    <AdminConfirmDialog v-model:open="askDelete" title="Excluir artigo?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove">
      “{{ saved?.title }}” será excluído de vez e o endereço deixa de funcionar. Esta ação não pode ser desfeita.
    </AdminConfirmDialog>
    <AdminConfirmDialog v-model:open="askLeave" title="Sair sem salvar?" confirm-label="Sair sem salvar" cancel-label="Continuar editando" destructive @confirm="leave" @cancel="stay">
      Há alterações que ainda não foram salvas e serão perdidas.
    </AdminConfirmDialog>
  </form>
</template>

<style scoped>
.editor { display: grid; gap: 16px; margin-top: 20px; min-width: 0; }
.editor.wide { grid-template-columns: minmax(0, 1fr) minmax(380px, 460px); gap: 20px; align-items: start; }
.panel-wrap { min-width: 0; }
.editor.wide .panel-wrap { grid-column: 2; grid-row: 1; position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; }
.layout { display: grid; gap: 20px; min-width: 0; }
.counter { align-self: flex-end; font-size: 12.5px; font-weight: 650; font-variant-numeric: tabular-nums; color: var(--muted); }
.counter[data-tone='ok'] { color: #1f7a3a; }
.counter[data-tone='warn'] { color: var(--a-warn); }
.counter[data-tone='fail'] { color: var(--a-danger); }
.main-col, .side-col, .stack { display: grid; gap: 20px; min-width: 0; }
.stack { gap: 16px; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 10px; font-size: 13px; }
.dirty { color: var(--a-warn); font-weight: 600; }
.muted { color: var(--muted); font-size: 13px; }
.warn { padding: 10px 12px; border-radius: 8px; background: var(--a-warn-bg); color: var(--a-warn); font-size: 13px; }
.note { padding: 10px 12px; border-radius: 8px; background: var(--a-info-bg); color: var(--a-info); font-size: 13px; font-weight: 600; }
.btn.danger { color: var(--a-danger); }
.snippet { display: grid; gap: 2px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 8px; background: #fafaf8; }
.s-url { font-size: 12px; color: #4d5156; overflow-wrap: anywhere; }
.s-title { font-size: 18px; color: #1a0dab; line-height: 1.3; }
.s-desc { font-size: 13.5px; color: #4d5156; overflow-wrap: anywhere; }
.ai-note { padding: 10px 12px; border-radius: 8px; background: var(--a-warn-bg); color: var(--a-warn); font-size: 13.5px; font-weight: 600; }
.h3 { margin: 14px 0 6px; font-size: 13px; font-weight: 650; }
.sources { display: grid; gap: 4px; padding-left: 18px; font-size: 13.5px; }
.sources a { color: var(--forest); text-decoration: underline; overflow-wrap: anywhere; }
.linkbtn { display: inline-flex; align-items: center; gap: 6px; justify-self: start; padding: 0; border: 0; background: none; color: var(--forest); font-size: 13px; font-weight: 600; }
.linkbtn:hover { text-decoration: underline; }
.inline-new { display: grid; gap: 8px; }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
.err { font-size: 12.5px; font-weight: 600; color: var(--a-danger); }
.sugg { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { padding: 3px 10px; border: 1px solid #c9d0ca; border-radius: 999px; background: var(--white); font-size: 12.5px; color: var(--ink); }
.chip:hover { background: var(--mint); }
</style>
