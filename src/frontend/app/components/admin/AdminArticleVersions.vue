<script setup lang="ts">
import type { ArticleDetail } from '~~/shared/types/api'
import type { ArticleVersionItem, VersionDiff } from '~~/shared/types/versions'
import { formatDateTime } from '~/utils/admin'
import { FIELD_LABEL, SOURCE_LABEL, fieldText } from '~/utils/versions'

/**
 * Histórico de versões do artigo (drawer): lista, diff contra a atual (ou contra outra versão) e
 * restauração com confirmação. `dirty` avisa que há edição não salva, que a restauração descarta.
 * Emite `restored` com o artigo devolvido; quem usa recarrega o formulário e a lista.
 */
const props = defineProps<{ open: boolean; slug: string; versions: ArticleVersionItem[]; dirty?: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; restored: [article: ArticleDetail] }>()

const api = useAdminApi()
const toast = useToast()

const selected = ref<number | null>(null)
const against = ref<'current' | number>('current')
const diff = ref<VersionDiff | null>(null)
const loading = ref(false)
const error = ref('')
const askRestore = ref(false)
const restoring = ref(false)
let seq = 0

async function loadDiff() {
  if (selected.value == null) return
  const mine = ++seq
  loading.value = true
  error.value = ''
  try {
    const out = await api.get<VersionDiff>(`/articles/${props.slug}/versions/${selected.value}/diff`, { query: { against: String(against.value) } })
    if (mine === seq) diff.value = out
  } catch (e) {
    if (mine === seq) {
      diff.value = null
      error.value = (e as Error).message
    }
  } finally {
    if (mine === seq) loading.value = false
  }
}

function select(n: number) {
  selected.value = n
  if (against.value === n) against.value = 'current'
  loadDiff()
}
watch(against, loadDiff)
// Ao abrir de novo, recomeça sem seleção antiga (a lista pode ter mudado).
watch(() => props.open, (o) => {
  if (o) {
    selected.value = null
    against.value = 'current'
    diff.value = null
    error.value = ''
  }
})

const compareOptions = computed(() => props.versions.filter((v) => v.number !== selected.value))
const selectedItem = computed(() => props.versions.find((v) => v.number === selected.value))

async function restore() {
  if (selected.value == null) return
  restoring.value = true
  try {
    const article = await api.post<ArticleDetail>(`/articles/${props.slug}/versions/${selected.value}/restore`)
    askRestore.value = false
    toast.success(`Versão ${selected.value} restaurada.`)
    emit('restored', article)
    selected.value = null
    diff.value = null
  } catch (e) {
    askRestore.value = false
    error.value = (e as Error).message
    toast.error((e as Error).message)
  } finally {
    restoring.value = false
  }
}

const close = () => emit('update:open', false)
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open && !askRestore.value) close()
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <div v-if="open" class="overlay" @click.self="close">
    <aside class="drawer" role="dialog" aria-label="Histórico de versões" data-testid="versions-drawer">
      <header class="head">
        <h2>Histórico de versões</h2>
        <button type="button" class="x" aria-label="Fechar histórico" @click="close"><AppIcon name="x" :size="20" /></button>
      </header>

      <div class="cols">
        <ul class="list" aria-label="Versões">
          <li v-for="v in versions" :key="v.number">
            <button type="button" class="ver" :class="{ on: selected === v.number }" :data-version="v.number" :aria-pressed="selected === v.number" @click="select(v.number)">
              <span class="top">
                <strong>Versão {{ v.number }}</strong>
                <span class="src" :data-source="v.source">{{ SOURCE_LABEL[v.source] ?? v.source }}</span>
              </span>
              <small>{{ formatDateTime(v.created_at) }}<template v-if="v.created_by"> · {{ v.created_by.name }}</template></small>
              <small v-if="v.note" class="note">{{ v.note }}</small>
              <small>{{ v.word_count }} palavras</small>
            </button>
          </li>
          <li v-if="!versions.length" class="none">Nenhuma versão registrada.</li>
        </ul>

        <section class="diff" aria-live="polite">
          <p v-if="selected == null" class="none">Selecione uma versão para comparar.</p>
          <template v-else>
            <div class="bar">
              <label class="cmp">Comparar com
                <select v-model="against" class="a-control" data-testid="against">
                  <option value="current">Versão atual</option>
                  <option v-for="v in compareOptions" :key="v.number" :value="v.number">Versão {{ v.number }}</option>
                </select>
              </label>
              <span v-if="diff" class="stats" data-testid="diff-stats"><b class="add">+{{ diff.stats.added }}</b> <b class="del">−{{ diff.stats.removed }}</b></span>
              <button type="button" class="btn btn-sm" :disabled="restoring" @click="askRestore = true">Restaurar esta versão</button>
            </div>

            <p v-if="loading" class="none" role="status">Carregando…</p>
            <p v-else-if="error" class="err" role="alert">{{ error }}</p>
            <template v-else-if="diff">
              <ul v-if="diff.fields.length" class="fields" aria-label="Campos alterados">
                <li v-for="f in diff.fields" :key="f.field" :data-field="f.field">
                  <strong>{{ FIELD_LABEL[f.field] ?? f.field }}</strong>
                  <span class="del">{{ fieldText(f.before) || '(vazio)' }}</span>
                  <span class="add">{{ fieldText(f.after) || '(vazio)' }}</span>
                </li>
              </ul>
              <div class="lines" data-testid="diff-lines">
                <template v-for="(l, i) in diff.lines" :key="i">
                  <div v-if="l.op === 'skip'" class="ln skip" data-op="skip">… {{ l.count }} linhas iguais</div>
                  <div v-else class="ln" :class="l.op" :data-op="l.op"><span class="sign" aria-hidden="true">{{ l.op === 'insert' ? '+' : l.op === 'delete' ? '−' : ' ' }}</span><span class="t">{{ l.text }}</span></div>
                </template>
                <p v-if="!diff.lines.length && !diff.fields.length" class="none">Sem diferenças.</p>
              </div>
            </template>
          </template>
        </section>
      </div>
    </aside>

    <AdminConfirmDialog v-model:open="askRestore" :title="`Restaurar a versão ${selected}?`" confirm-label="Restaurar" :loading="restoring" @confirm="restore">
      <p v-if="dirty" class="dirty" data-testid="dirty-warning">Há alterações não salvas no editor. Elas serão descartadas.</p>
      O artigo volta ao conteúdo da versão {{ selected }}{{ selectedItem ? ` (${formatDateTime(selectedItem.created_at)})` : '' }}. O slug, o status e a data de publicação não mudam, e a restauração vira uma nova versão.
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.overlay { position: fixed; inset: 0; z-index: 80; display: flex; justify-content: flex-end; background: rgba(5, 5, 5, 0.45); }
.drawer { display: flex; flex-direction: column; width: min(960px, 100vw); height: 100%; background: var(--paper); box-shadow: -16px 0 48px rgba(0, 0, 0, 0.25); }
.head { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid var(--line); background: var(--white); }
.head h2 { font-size: 17px; font-weight: 650; }
.x { padding: 6px; border: 0; background: none; color: var(--ink); }
.cols { display: grid; grid-template-columns: 280px minmax(0, 1fr); flex: 1; min-height: 0; }
.list { margin: 0; padding: 12px; overflow-y: auto; list-style: none; display: grid; gap: 8px; align-content: start; border-right: 1px solid var(--line); }
.ver { display: grid; gap: 2px; width: 100%; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--white); text-align: left; font: inherit; color: var(--ink); }
.ver:hover { background: #f6f7f5; }
.ver.on { border-color: var(--forest); box-shadow: inset 3px 0 0 var(--green); }
.ver small { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
.ver .note { color: #4a524c; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.src { padding: 2px 8px; border-radius: 999px; background: var(--a-info-bg); color: var(--a-info); font-size: 11px; font-weight: 700; }
.diff { min-width: 0; padding: 16px; overflow-y: auto; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 14px; }
.cmp { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
.cmp .a-control { width: auto; }
.stats { margin-right: auto; font-variant-numeric: tabular-nums; }
.add { color: #17653a; }
.del { color: var(--a-danger); }
.fields { margin: 0 0 14px; padding: 0; list-style: none; display: grid; gap: 8px; }
.fields li { display: grid; gap: 2px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--white); font-size: 13.5px; overflow-wrap: anywhere; }
.fields .del { background: #fdecea; text-decoration: line-through; }
.fields .add { background: #e1f3e6; }
.lines { border: 1px solid var(--line); border-radius: 8px; background: var(--white); font-family: ui-monospace, monospace; font-size: 12.5px; }
.ln { display: flex; gap: 8px; padding: 2px 10px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.ln .t { min-width: 0; }
.ln.insert { background: #e1f3e6; color: #17653a; }
.ln.delete { background: #fdecea; color: var(--a-danger); }
.ln.skip { color: var(--muted); background: #f3f4f1; font-style: italic; }
.none { margin: 0; padding: 8px 0; color: var(--muted); font-size: 14px; }
.err { color: var(--a-danger); font-weight: 600; }
.dirty { margin-bottom: 10px; padding: 8px 10px; border-radius: 8px; background: var(--a-warn-bg); color: var(--a-warn); font-weight: 600; }
@media (max-width: 900px) {
  .cols { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); overflow-y: auto; }
  .list { max-height: 240px; border-right: 0; border-bottom: 1px solid var(--line); }
  .diff { overflow-x: hidden; }
}
</style>
