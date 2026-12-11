<script setup lang="ts">
import type { Paginated } from '~~/shared/types/api'
import type { Media } from '~~/shared/types/content'
import { AdminApiError } from '~/composables/useAdminApi'
import { formatDateTime } from '~/utils/admin'
import { formatBytes } from '~/utils/admin-content'
import { altFromFilename, imageMarkdown } from '~/utils/markdown-edit'
import { checkImageFile, MEDIA_ACCEPT } from '~/utils/media'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Mídia' })

const PAGE_SIZE = 24
const api = useAdminApi()
const toast = useToast()
const route = useRoute()
const router = useRouter()

const page = computed(() => Math.max(1, Number.parseInt(String(route.query.page ?? '1'), 10) || 1))
const { data, status, error, refresh } = await useAsyncData(
  'admin-media',
  () => api.get<Paginated<Media>>('/media', { query: { page: page.value } }),
  { server: false, default: () => ({ items: [], count: 0 }) as Paginated<Media>, watch: [page] },
)
const totalPages = computed(() => Math.max(1, Math.ceil(data.value.count / PAGE_SIZE)))
const goPage = (p: number) => router.push({ path: route.path, query: p > 1 ? { page: String(p) } : {} })

// ---------- envio (vários arquivos, um de cada vez; o backend converte para WebP) ----------
interface UploadItem {
  key: number
  name: string
  progress: number
  state: 'uploading' | 'done' | 'error'
  error: string
}
const queue = ref<UploadItem[]>([])
const dragging = ref(false)
const picker = ref<HTMLInputElement>()
let seq = 0

async function uploadAll(files: File[]) {
  const items = files.map((f) => reactive<UploadItem>({ key: ++seq, name: f.name, progress: 0, state: 'uploading', error: '' }))
  queue.value = [...items, ...queue.value].slice(0, 30)
  for (const [i, f] of files.entries()) {
    const item = items[i]!
    const problem = checkImageFile(f)
    if (problem) {
      Object.assign(item, { state: 'error', error: problem })
      continue
    }
    try {
      await api.upload<Media>(f, (p) => (item.progress = p))
      Object.assign(item, { state: 'done', progress: 100 })
    } catch (e) {
      Object.assign(item, { state: 'error', error: e instanceof AdminApiError ? e.message : 'Falha no envio.' })
    }
  }
  if (items.some((i) => i.state === 'done')) {
    if (page.value !== 1) await goPage(1)
    else await refresh()
  }
}
const onPick = (e: Event) => {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (files.length) uploadAll(files)
}
function onDrop(e: DragEvent) {
  dragging.value = false
  const files = [...(e.dataTransfer?.files ?? [])]
  if (files.length) uploadAll(files)
}
const clearFinished = () => (queue.value = queue.value.filter((i) => i.state === 'uploading'))

// ---------- copiar ----------
async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${what} copiado.`)
  } catch {
    toast.error('Não foi possível copiar. Selecione e copie manualmente.')
  }
}

// ---------- excluir ----------
const toDelete = ref<Media | null>(null)
const deleting = ref(false)
async function remove() {
  if (!toDelete.value) return
  deleting.value = true
  try {
    await api.del(`/media/${toDelete.value.id}`)
    toast.success('Imagem excluída.')
    toDelete.value = null
    // Se a página ficou vazia (era o último item), volta uma.
    if (data.value.items.length === 1 && page.value > 1) await goPage(page.value - 1)
    else await refresh()
  } catch (e) {
    toast.error(e instanceof AdminApiError ? e.message : 'Não foi possível excluir.')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div>
    <AdminPageHeader title="Mídia" subtitle="Imagens enviadas. Formatos JPEG, PNG, WEBP e GIF, até 10 MB; viram WebP de no máximo 2400 px." />

    <div
      class="drop"
      :class="{ over: dragging }"
      @dragenter.prevent="dragging = true"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <AppIcon name="upload" :size="28" />
      <p>Arraste imagens para cá ou</p>
      <button type="button" class="btn btn-sm" @click="picker?.click()">Escolher arquivos</button>
      <input ref="picker" type="file" class="sr-only" multiple :accept="MEDIA_ACCEPT" aria-label="Escolher imagens para enviar" @change="onPick">
    </div>

    <ul v-if="queue.length" class="queue" aria-label="Envios">
      <li v-for="u in queue" :key="u.key" :class="u.state">
        <span class="q-name">{{ u.name }}</span>
        <span v-if="u.state === 'uploading'" class="q-bar" role="progressbar" :aria-label="`Enviando ${u.name}`" :aria-valuenow="u.progress" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: `${u.progress}%` }" /></span>
        <span v-else-if="u.state === 'done'" class="q-ok">Enviado</span>
        <span v-else class="q-err" role="alert">{{ u.error }}</span>
      </li>
      <li class="q-clear"><button type="button" class="linkbtn" @click="clearFinished">Limpar lista</button></li>
    </ul>

    <div v-if="error" class="notice" role="alert">
      <p>Não foi possível carregar a mídia. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <AdminEmptyState v-else-if="status !== 'pending' && !data.items.length" title="Nenhuma imagem ainda" description="Envie a primeira usando a área acima." icon="image" />
    <ul v-else class="grid" aria-label="Imagens">
      <li v-for="m in data.items" :key="m.id" class="item">
        <a :href="m.url" target="_blank" rel="noopener" class="thumb" :aria-label="`Abrir ${m.original_name}`">
          <img :src="m.url" :alt="altFromFilename(m.original_name)" loading="lazy" width="240" height="160">
        </a>
        <div class="info">
          <p class="n" :title="m.original_name">{{ m.original_name }}</p>
          <p class="d">{{ m.width }}×{{ m.height }} · {{ formatBytes(m.size) }} · {{ formatDateTime(m.created_at).split(' ')[0] }}</p>
        </div>
        <div class="btns">
          <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Copiar URL de ${m.original_name}`" @click="copy(m.url, 'URL')"><AppIcon name="link" :size="14" />Copiar URL</button>
          <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Copiar Markdown de ${m.original_name}`" @click="copy(imageMarkdown(altFromFilename(m.original_name), m.url), 'Markdown')"><AppIcon name="copy" :size="14" />Markdown</button>
          <button type="button" class="btn btn-ghost btn-sm danger" :aria-label="`Excluir ${m.original_name}`" @click="toDelete = m"><AppIcon name="trash" :size="14" /></button>
        </div>
      </li>
    </ul>

    <AdminPagination :page="page" :total-pages="totalPages" :total="data.count" @update:page="goPage" />

    <AdminConfirmDialog :open="!!toDelete" title="Excluir imagem?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove" @cancel="toDelete = null" @update:open="(o) => !o && (toDelete = null)">
      O arquivo será apagado. Artigos, cases e capas que usam esta URL vão ficar com a imagem quebrada. Esta ação não pode ser desfeita.
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.drop { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 20px 0; padding: 28px; border: 2px dashed #c9d0ca; border-radius: var(--radius); background: var(--white); color: var(--muted); text-align: center; }
.drop.over { border-color: var(--green); background: #f0faf4; }
.queue { display: grid; gap: 6px; margin: 0 0 20px; padding: 0; list-style: none; }
.queue li { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--white); font-size: 13.5px; }
.q-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q-bar { width: 140px; height: 6px; overflow: hidden; border-radius: 3px; background: #e5e8e4; }
.q-bar span { display: block; height: 100%; background: var(--green); }
.q-ok { color: var(--forest); font-weight: 600; }
.q-err { color: var(--a-danger); font-weight: 600; }
.q-clear { justify-content: flex-end; border: 0 !important; background: none !important; padding: 0 !important; }
.linkbtn { padding: 0; border: 0; background: none; color: var(--forest); font-size: 13px; font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; margin: 0; padding: 0; list-style: none; }
.item { display: grid; gap: 10px; padding: 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.thumb { display: block; overflow: hidden; border-radius: 8px; background: #eceeea; aspect-ratio: 3 / 2; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13.5px; font-weight: 600; }
.d { font-size: 12.5px; color: var(--muted); }
.btns { display: flex; flex-wrap: wrap; gap: 6px; }
.btns .btn { padding: 6px 10px; min-height: 34px; font-size: 13px; }
.danger { color: var(--a-danger); }
.notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: var(--a-radius); background: var(--a-danger-bg); color: var(--a-danger); }
</style>
