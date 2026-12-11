<script setup lang="ts">
const site = useSiteLinks()
</script>

<template>
  <aside id="analise" class="cta-card on-dark" aria-labelledby="cta-card-titulo">
    <span class="label">Assessoria comercial</span>
    <h2 id="cta-card-titulo">Quer aplicar isso no seu time? <em>A gente faz junto.</em></h2>
    <p>Analisamos como seu comercial funciona hoje e mostramos onde as oportunidades estão se perdendo.</p>
    <a class="btn" :href="site.analise">Solicitar análise <span class="arrow" aria-hidden="true">↗</span></a>
  </aside>
</template>

<style scoped>
.cta-card {
  position: relative;
  display: grid;
  gap: 18px;
  align-content: start;
  padding: 36px 32px;
  border-radius: var(--radius);
  background: var(--black);
  color: #fff;
  overflow: hidden;
}
.cta-card::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 4px;
  background: var(--green);
}
h2 {
  font-size: 26px;
  font-weight: 630;
  line-height: 1.2;
  letter-spacing: -0.035em;
}
h2 em { font-style: normal; color: var(--green); }
p { font-size: 15px; color: var(--on-dark); }
.btn { justify-self: start; margin-top: 6px; }

@media (max-width: 760px) {
  .cta-card { padding: 30px 22px; }
  .btn { justify-self: stretch; }
}
</style>
