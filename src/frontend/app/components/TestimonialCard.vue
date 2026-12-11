<script setup lang="ts">
import type { Testimonial } from '~~/shared/types/api'

const props = defineProps<{ testimonial: Testimonial }>()

// Foto que quebra (URL velha, host fora do ar) cai para as iniciais, para o
// card nunca mostrar o ícone de imagem quebrada.
const photoFailed = ref(false)
watch(() => props.testimonial.photo_url, () => (photoFailed.value = false))

// "Cargo · Empresa" sem separador solto quando falta uma das partes.
const byline = computed(() => [props.testimonial.role, props.testimonial.company].filter(Boolean).join(' · '))
</script>

<template>
  <figure class="testimonial-card">
    <div v-if="testimonial.highlight" class="stat">
      <strong class="stat-value">{{ testimonial.highlight }}</strong>
      <span v-if="testimonial.highlight_label" class="stat-label">{{ testimonial.highlight_label }}</span>
    </div>

    <blockquote class="quote">
      <p>{{ testimonial.quote }}</p>
    </blockquote>

    <figcaption class="who">
      <!-- Decorativa: o nome já está em texto logo ao lado. -->
      <img
        v-if="testimonial.photo_url && !photoFailed"
        class="avatar"
        :src="testimonial.photo_url"
        alt=""
        loading="lazy"
        width="48"
        height="48"
        @error="photoFailed = true"
      />
      <span v-else class="avatar initials" aria-hidden="true">{{ initials(testimonial.customer_name) }}</span>
      <span class="id">
        <span class="name">{{ testimonial.customer_name }}</span>
        <span v-if="byline" class="byline">{{ byline }}</span>
      </span>
    </figcaption>

    <!-- Link esticado: o card inteiro é clicável; o nome entra no nome acessível. -->
    <NuxtLink class="more stretched" :to="`/clientes/${testimonial.slug}`">
      {{ testimonial.has_story ? 'Ler o case' : 'Ver depoimento' }}
      <span class="sr-only">de {{ testimonial.customer_name }}</span>
      <span aria-hidden="true">→</span>
    </NuxtLink>
  </figure>
</template>

<style scoped>
.testimonial-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 22px;
  height: 100%;
  margin: 0;
  padding: 30px 28px 26px;
  border: 1px solid var(--dark-line);
  border-radius: 18px;
  background: var(--dark-2);
  transition: border-color 0.2s;
}
.testimonial-card:hover { border-color: var(--green); }
.testimonial-card:focus-within { outline: 3px solid var(--green); outline-offset: 4px; }
.stretched { outline: none; }
.stretched::after { content: ''; position: absolute; inset: 0; border-radius: 18px; }
.more { font-size: 14px; font-weight: 600; color: var(--green); }
.testimonial-card:hover .more { text-decoration: underline; }
.stat { display: grid; gap: 2px; }
.stat-value {
  font-size: clamp(40px, 4vw, 52px);
  font-weight: 650;
  line-height: 1;
  letter-spacing: -0.045em;
  color: var(--green);
}
.stat-label { font-size: 14px; color: var(--on-dark-muted); }
.quote { flex: 1; margin: 0; }
.quote p {
  font-size: 16px;
  line-height: 1.65;
  color: var(--on-dark);
}
.who {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-top: 20px;
  border-top: 1px solid var(--dark-line);
}
.avatar {
  flex: none;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  object-fit: cover;
}
.initials {
  display: grid;
  place-items: center;
  background: var(--mint);
  color: var(--forest);
  font-size: 15px;
  font-weight: 700;
}
.id { display: grid; gap: 2px; min-width: 0; }
.name { font-size: 15px; font-weight: 600; color: #fff; }
.byline { font-size: 13px; color: var(--on-dark-muted); }
</style>
