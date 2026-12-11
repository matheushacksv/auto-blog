<script setup lang="ts">
const site = useSiteLinks()
</script>

<template>
  <section id="analise" class="cta-band on-dark" aria-labelledby="cta-titulo">
    <div class="container cta-inner reveal">
      <div>
        <span class="label">Assessoria comercial</span>
        <h2 id="cta-titulo" class="section-title">Quer aplicar isso no seu time? <em>A gente faz junto.</em></h2>
        <p class="lead">
          Analisamos como seu comercial funciona hoje e mostramos onde as oportunidades estão se perdendo.
        </p>
      </div>
      <a class="btn" :href="site.analise">Quero uma Análise do Meu Comercial <span class="arrow" aria-hidden="true">↗</span></a>
    </div>
  </section>
</template>

<style scoped>
.cta-band {
  padding: 96px 0;
  background: var(--dark-1);
  border-top: 1px solid var(--dark-line);
  color: #fff;
}
.cta-inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 48px;
  align-items: end;
}
.section-title { max-width: 760px; }
.lead { max-width: 600px; color: var(--on-dark); }

@media (max-width: 1050px) {
  .cta-inner { grid-template-columns: 1fr; gap: 32px; align-items: start; }
}
@media (max-width: 760px) {
  .cta-band { padding: 74px 0; }
  .btn { width: 100%; white-space: normal; text-align: center; }
}
</style>
