<script setup lang="ts">
/**
 * Barra fixa de CTA no mobile: lá o botão do cabeçalho está atrás do
 * hambúrguer. Aparece depois que o hero sai e some quando a faixa de CTA
 * entra, para não ter dois botões iguais na mesma tela.
 */
const site = useSiteLinks()
const passouHero = ref(false)
const naFaixa = ref(false)

onMounted(() => {
  if (!window.matchMedia('(max-width: 760px)').matches) return

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.target.id === 'hero') passouHero.value = !e.isIntersecting
      if (e.target.id === 'analise') naFaixa.value = e.isIntersecting
    }
  }, { threshold: 0 })

  for (const id of ['hero', 'analise']) {
    const el = document.getElementById(id)
    if (el) io.observe(el)
  }
  onBeforeUnmount(() => io.disconnect())
})

const mostrar = computed(() => passouHero.value && !naFaixa.value)
</script>

<template>
  <Transition name="sticky">
    <div v-if="mostrar" class="mobile-fixed">
      <a class="btn" :href="site.analise">Solicitar análise do meu comercial <span class="arrow" aria-hidden="true">↗</span></a>
    </div>
  </Transition>
</template>

<style scoped>
.mobile-fixed {
  position: fixed;
  z-index: 30;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  padding: 11px 16px;
  padding-bottom: calc(11px + env(safe-area-inset-bottom));
  background: rgba(5, 5, 5, 0.97);
  box-shadow: 0 -8px 25px rgba(0, 0, 0, 0.28);
}
.mobile-fixed .btn {
  width: 100%;
  min-height: 46px;
}

.sticky-enter-active,
.sticky-leave-active {
  transition: transform 0.35s var(--ease-out), opacity 0.35s;
}
.sticky-enter-from,
.sticky-leave-to {
  transform: translateY(100%);
  opacity: 0;
}

@media (min-width: 761px) {
  .mobile-fixed { display: none; }
}
</style>
