<script setup lang="ts">
import type { Testimonial } from '~~/shared/types/api'

defineProps<{ testimonials: Testimonial[] }>()
</script>

<template>
  <section id="clientes" class="section proofs on-dark" aria-labelledby="clientes-titulo">
    <div class="container">
      <div class="head reveal">
        <span class="label">Clientes</span>
        <h2 id="clientes-titulo" class="section-title">Quem contratou conta o que <em>mudou no comercial</em></h2>
      </div>
      <div class="grid stagger">
        <TestimonialCard v-for="t in testimonials" :key="t.id" :testimonial="t" />
      </div>
    </div>
  </section>
</template>

<style scoped>
/* Faixa escura de ponta a ponta: quebra o ritmo claro da home, como a seção
   de provas da LP. */
.proofs {
  padding: 80px 0;
  background: var(--dark-1);
  color: var(--on-dark);
}
.head .section-title { max-width: 760px; margin-bottom: 40px; font-size: clamp(30px, 3.4vw, 46px); }
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}
@media (max-width: 1050px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .proofs { padding: 56px 0; }
  .grid { grid-template-columns: 1fr; }
}
</style>
