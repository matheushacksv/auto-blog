<script setup lang="ts">
import type { AdminUser } from '~~/shared/types/admin'
import { ADMIN_NAV, isNavActive } from '~/utils/admin'

// Admin nunca é indexado nem herda o título do blog público.
useHead({
  titleTemplate: (t) => (t ? `${t} · Admin GE` : 'Admin GE'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

const route = useRoute()
const user = useState<AdminUser | null>('adminUser', () => null)
const menuOpen = ref(false)
const allowedNav = computed(() => ADMIN_NAV.filter(item => !item.superuserOnly || user.value?.is_superuser))
const current = computed(() => allowedNav.value.find((i) => isNavActive(i, route.path)))
const displayName = computed(() => user.value?.name || user.value?.email || '')

// Badge "Para revisar": atualiza ao navegar e a cada 60 s com a aba visível.
const { total: reviewTotal, refresh: refreshReviewCount } = useReviewQueueCount()
const { refreshCount: refreshNotifications } = useNotifications()
let reviewTimer: ReturnType<typeof setInterval> | null = null
const onReviewVisibility = () => {
  if (document.visibilityState === 'visible') {
    refreshReviewCount()
    refreshNotifications()
  }
}
watch(() => route.fullPath, () => {
  menuOpen.value = false
  refreshReviewCount()
  refreshNotifications()
})
onMounted(() => {
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (menuOpen.value = false)
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onReviewVisibility)
  refreshReviewCount()
  refreshNotifications()
  reviewTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      refreshReviewCount()
      refreshNotifications()
    }
  }, 60_000)
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey)
    document.removeEventListener('visibilitychange', onReviewVisibility)
    if (reviewTimer) clearInterval(reviewTimer)
    reviewTimer = null
  })
})
</script>

<template>
  <div class="admin">
    <aside class="side" :class="{ open: menuOpen }">
      <div class="side-head">
        <NuxtLink to="/admin" class="brand" aria-label="Painel do admin">
          <img src="/logo-completo.webp" alt="Grupo Enriquecedor" width="160" height="21">
          <span class="tag">Admin</span>
        </NuxtLink>
        <button
          class="toggle"
          type="button"
          :aria-label="menuOpen ? 'Fechar menu' : 'Abrir menu'"
          :aria-expanded="menuOpen"
          aria-controls="admin-nav"
          @click="menuOpen = !menuOpen"
        >
          <AppIcon :name="menuOpen ? 'x' : 'menu'" :size="24" />
        </button>
      </div>

      <div id="admin-nav" class="side-body">
        <nav aria-label="Navegação do admin">
          <NuxtLink
            v-for="item in allowedNav"
            :key="item.to"
            :to="item.to"
            class="nav-link"
            :class="{ active: isNavActive(item, route.path) }"
            :aria-current="isNavActive(item, route.path) ? 'page' : undefined"
          >
            <AppIcon :name="item.icon" :size="18" /><span class="nav-label">{{ item.label }}</span>
            <span
              v-if="item.to === '/admin/revisao' && reviewTotal > 0"
              class="nav-badge"
              data-testid="review-badge"
              :aria-label="`${reviewTotal} itens para revisar`"
            >{{ reviewTotal }}</span>
          </NuxtLink>
        </nav>
        <div class="user">
          <span class="who" :title="user?.email">{{ displayName }}</span>
          <button type="button" class="logout" @click="adminLogout()"><AppIcon name="log-out" :size="16" />Sair</button>
        </div>
      </div>
    </aside>

    <div class="content">
      <div class="topbar">
        <span class="topbar-title">{{ current?.label }}</span>
        <div class="topbar-end">
          <NuxtLink to="/" class="blog-link" target="_blank" rel="noopener">Ver blog <span aria-hidden="true">↗</span></NuxtLink>
          <AdminNotificationBell />
        </div>
      </div>
      <main id="conteudo" class="main">
        <slot />
      </main>
    </div>
    <AdminToasts />
  </div>
</template>

<style src="~/assets/css/admin.css"></style>
<style scoped>
.admin { display: grid; grid-template-columns: 264px minmax(0, 1fr); min-height: 100vh; background: var(--paper); }

.side { position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; background: var(--black); color: var(--on-dark); }
.side-head { display: flex; align-items: center; justify-content: space-between; padding: 24px 22px 18px; }
.brand { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.brand img { width: 160px; height: auto; }
.tag { color: var(--green); font-size: 11px; font-weight: 700; letter-spacing: 0.115em; text-transform: uppercase; }
.toggle { display: none; padding: 8px; border: 0; background: transparent; color: #fff; }
.side-body { display: flex; flex: 1; flex-direction: column; min-height: 0; padding: 0 12px 16px; }
nav { display: flex; flex: 1; flex-direction: column; gap: 2px; overflow-y: auto; }
.nav-link { display: flex; align-items: center; gap: 12px; padding: 11px 12px; border-radius: 8px; color: var(--on-dark); font-size: 14px; font-weight: 550; }
.nav-link:hover { background: var(--dark-2); }
.nav-link.active { background: rgba(23, 184, 103, 0.14); color: #fff; box-shadow: inset 3px 0 0 var(--green); }
.nav-link.active svg { color: var(--green); }
.nav-label { min-width: 0; overflow-wrap: anywhere; }
.nav-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 20px; margin-left: auto; padding: 0 7px; border-radius: 999px; background: var(--green); color: #fff; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
.user { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; padding: 14px 12px 0; border-top: 1px solid var(--dark-line); }
.who { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.logout { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border: 1px solid var(--dark-line); border-radius: 8px; background: transparent; color: var(--on-dark); font-size: 13px; font-weight: 600; }
.logout:hover { border-color: var(--green); color: #fff; }

.topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 36px; border-bottom: 1px solid var(--line); background: var(--white); }
.topbar-title { font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.topbar-end { display: flex; align-items: center; gap: 16px; }
.blog-link { font-size: 13px; font-weight: 600; color: var(--forest); }
.blog-link:hover { text-decoration: underline; }
.main { padding: 32px 36px 64px; }

@media (max-width: 900px) {
  .admin { grid-template-columns: minmax(0, 1fr); }
  .side { position: sticky; z-index: 60; height: auto; }
  .side-head { padding: 12px 18px; flex-direction: row; }
  .brand { flex-direction: row; align-items: center; gap: 12px; }
  .toggle { display: block; }
  .side-body { display: none; max-height: calc(100vh - 64px); overflow-y: auto; }
  .side.open .side-body { display: flex; }
  .topbar, .main { padding-left: 18px; padding-right: 18px; }
  .main { padding-top: 24px; }
}
</style>
