<script setup lang="ts">
import type { AdminNotification } from '~~/shared/types/notifications'
import { LEVEL_ICON, timeAgo } from '~/utils/notifications'

/**
 * Sino de avisos do topo do admin. O contador é atualizado pelo layout (`refreshCount`); ao abrir,
 * carrega a lista. Dropdown no desktop e painel em tela cheia no mobile (CSS). Esc e clique fora fecham.
 */
const { items, unread, load, markRead, markAllRead } = useNotifications()
const open = ref(false)
const root = ref<HTMLElement>()
const uid = useId()

async function toggle() {
  open.value = !open.value
  if (open.value) await load()
}
async function choose(n: AdminNotification) {
  await markRead(n)
  open.value = false
  if (n.link) await navigateTo(n.link)
}

function onDocClick(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div ref="root" class="bell">
    <button
      type="button"
      class="bell-btn"
      data-testid="bell"
      :aria-expanded="open"
      :aria-controls="`${uid}-panel`"
      :aria-label="unread > 0 ? `Avisos: ${unread} não lidos` : 'Avisos'"
      @click="toggle"
    >
      <AppIcon name="bell" :size="20" />
      <span v-if="unread > 0" class="count" data-testid="bell-count">{{ unread > 99 ? '99+' : unread }}</span>
    </button>

    <section v-if="open" :id="`${uid}-panel`" class="panel" aria-label="Avisos" data-testid="bell-panel">
      <header class="head">
        <h2>Avisos</h2>
        <button type="button" class="all" :disabled="unread === 0" @click="markAllRead">Marcar todos como lidos</button>
        <button type="button" class="close" aria-label="Fechar avisos" @click="open = false"><AppIcon name="x" :size="18" /></button>
      </header>
      <ul v-if="items.length" class="list">
        <li v-for="n in items" :key="n.id">
          <button
            type="button"
            class="item"
            :class="[`lv-${n.level}`, { unread: !n.read, resolved: !!n.resolved_at }]"
            :data-notification="n.id"
            @click="choose(n)"
          >
            <AppIcon :name="LEVEL_ICON[n.level]" :size="18" class="ico" />
            <span class="txt">
              <strong>{{ n.title }}</strong>
              <span class="body">{{ n.body }}</span>
              <small>{{ timeAgo(n.created_at) }}<template v-if="n.resolved_at"> · resolvido</template></small>
            </span>
            <span v-if="!n.read" class="dot" aria-label="Não lido" />
          </button>
        </li>
      </ul>
      <p v-else class="empty">Nenhum aviso por enquanto.</p>
    </section>
  </div>
</template>

<style scoped>
.bell { position: relative; }
.bell-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border: 1px solid var(--line); border-radius: 10px; background: var(--white); color: var(--ink); }
.bell-btn:hover { background: #f0f2ef; }
.bell-btn:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.count { position: absolute; top: -6px; right: -6px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; background: var(--a-danger); color: #fff; font-size: 11px; font-weight: 700; line-height: 20px; text-align: center; font-variant-numeric: tabular-nums; }
.panel { position: absolute; top: calc(100% + 8px); right: 0; z-index: 70; display: flex; flex-direction: column; width: min(400px, calc(100vw - 24px)); max-height: min(520px, 80vh); border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); box-shadow: 0 16px 48px rgba(0, 0, 0, 0.18); }
.head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--line); }
.head h2 { margin-right: auto; font-size: 15px; font-weight: 650; }
.all { padding: 0; border: 0; background: none; color: var(--forest); font-size: 13px; font-weight: 600; }
.all:hover:not(:disabled) { text-decoration: underline; }
.all:disabled { color: var(--muted); cursor: default; }
.close { display: none; padding: 4px; border: 0; background: none; color: var(--ink); }
.list { margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.item { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 12px 14px; border: 0; border-bottom: 1px solid var(--line); background: var(--white); text-align: left; font: inherit; color: var(--ink); }
.item:hover { background: #f6f7f5; }
.item.unread { background: #f4fbf7; }
.item.resolved { opacity: 0.55; }
.ico { flex: none; margin-top: 2px; }
.lv-info .ico { color: var(--a-info); }
.lv-warning .ico { color: var(--a-warn); }
.lv-error .ico { color: var(--a-danger); }
.txt { display: grid; gap: 2px; min-width: 0; font-size: 13.5px; }
.txt strong { font-weight: 650; overflow-wrap: anywhere; }
.body { color: #4a524c; overflow-wrap: anywhere; }
.txt small { color: var(--muted); font-size: 12px; }
.dot { flex: none; width: 8px; height: 8px; margin-top: 6px; border-radius: 50%; background: var(--green); }
.empty { padding: 24px 14px; color: var(--muted); font-size: 14px; text-align: center; }
@media (max-width: 900px) {
  .panel { position: fixed; inset: 0; width: auto; max-height: none; border: 0; border-radius: 0; }
  .close { display: inline-flex; }
}
</style>
