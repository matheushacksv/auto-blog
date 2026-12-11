<script setup lang="ts">
const aberto = ref(false)
const site = useSiteLinks()

const links = [
  { label: 'Artigos', to: '/artigos' },
  { label: 'Grupo Enriquecedor', href: site.site },
]

onMounted(() => {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') aberto.value = false
  }
  window.addEventListener('keydown', onKey)
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
})
</script>

<template>
  <header id="topo" class="site-header">
    <div class="container head-inner">
      <NuxtLink class="brand" to="/" aria-label="Blog do Grupo Enriquecedor, ir ao início">
        <img src="/logo-completo.webp" alt="Grupo Enriquecedor" width="230" height="30">
        <span class="brand-tag">Blog</span>
      </NuxtLink>
      <nav class="desktop-nav" aria-label="Navegação principal">
        <NuxtLink v-for="l in links" :key="l.label" :to="l.to ?? l.href" :external="!!l.href">{{ l.label }}</NuxtLink>
      </nav>
      <a class="btn nav-cta" :href="site.analise">Solicitar análise <span class="arrow" aria-hidden="true">↗</span></a>
      <button
        class="mobile-toggle"
        type="button"
        :aria-label="aberto ? 'Fechar menu' : 'Abrir menu'"
        :aria-expanded="aberto"
        aria-controls="mobile-nav"
        @click="aberto = !aberto"
      >
        <AppIcon :name="aberto ? 'x' : 'menu'" :size="26" />
      </button>
    </div>
    <nav id="mobile-nav" class="container mobile-nav" :class="{ open: aberto }" aria-label="Navegação móvel">
      <NuxtLink v-for="l in links" :key="l.label" :to="l.to ?? l.href" :external="!!l.href" @click="aberto = false">{{ l.label }}</NuxtLink>
      <a :href="site.analise" @click="aberto = false">Análise do comercial</a>
    </nav>
  </header>
</template>

<style scoped>
.site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: #000;
  border-bottom: 1px solid #202620;
}
.head-inner {
  height: 78px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}
.brand img {
  width: 230px;
  height: auto;
}
/* O logo só existe na versão para fundo escuro; "Blog" vai como texto ao
   lado, separado por um fio, em vez de mexer na marca. */
.brand-tag {
  padding-left: 14px;
  border-left: 1px solid var(--dark-line);
  color: var(--green);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.115em;
  text-transform: uppercase;
}

.desktop-nav {
  display: flex;
  align-items: center;
  gap: 24px;
  margin-left: auto;
  font-size: 13px;
  font-weight: 500;
  color: #dce3dd;
}
.desktop-nav a:hover { color: var(--green); }

.nav-cta {
  min-height: 42px;
  padding: 10px 19px;
  font-size: 13px;
}

.mobile-toggle {
  display: none;
  background: transparent;
  border: 0;
  color: #fff;
  padding: 8px;
}
.mobile-nav { display: none; }

@media (max-width: 1050px) {
  .desktop-nav { gap: 15px; }
}

@media (max-width: 760px) {
  .head-inner { height: 66px; }
  .brand { gap: 10px; }
  .brand img { width: 191px; }
  .brand-tag { padding-left: 10px; font-size: 11px; }
  .desktop-nav,
  .nav-cta { display: none; }
  .mobile-toggle { display: block; }
  .mobile-nav.open {
    display: grid;
    padding: 12px 0 22px;
    border-top: 1px solid #273229;
  }
  .mobile-nav a {
    padding: 12px 8px;
    font-size: 15px;
    font-weight: 600;
    color: #f2f4f2;
    border-bottom: 1px solid #273229;
  }
}
</style>
