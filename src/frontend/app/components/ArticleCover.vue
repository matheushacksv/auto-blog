<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    slug: string
    src?: string | null
    /** Capa acima da dobra (destaque): carrega já, com prioridade. */
    eager?: boolean
    /** Largura em que a imagem aparece, para o navegador escolher. */
    sizes?: string
  }>(),
  { src: null, eager: false, sizes: '(max-width: 760px) 100vw, 600px' },
)

// Imagem que falha (URL quebrada, CDN fora) cai na ilustração em vez de
// deixar um buraco no card.
const failed = ref(false)
watch(() => props.src, () => (failed.value = false))

const cover = computed(() => coverFor(props.slug))
const p = computed(() => cover.value.palette)
</script>

<template>
  <div class="cover">
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      width="1280"
      height="720"
      :sizes="sizes"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      decoding="async"
      @error="failed = true"
    >
    <!-- Ilustração decorativa: o título do artigo já está ao lado. -->
    <svg
      v-else
      class="art"
      :data-motif="cover.motif"
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="320" height="180" :fill="p.bg" />

      <g v-if="cover.motif === 'bars'">
        <rect x="58" y="112" width="34" height="44" rx="6" :fill="p.soft" />
        <rect x="106" y="88" width="34" height="68" rx="6" :fill="p.accent" />
        <rect x="154" y="64" width="34" height="92" rx="6" :fill="p.primary" />
        <rect x="202" y="38" width="34" height="118" rx="6" :fill="p.primary" />
        <path d="M60 96 L118 70 L168 50 L250 20" fill="none" :stroke="p.soft" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M232 18 L252 19 L247 38" fill="none" :stroke="p.soft" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="44" y="156" width="210" height="4" rx="2" :fill="p.primary" opacity=".5" />
      </g>

      <g v-else-if="cover.motif === 'funnel'">
        <path d="M86 32 H234 L212 66 H108 Z" :fill="p.accent" />
        <path d="M112 74 H208 L190 104 H130 Z" :fill="p.primary" />
        <path d="M134 112 H186 L174 136 H146 Z" :fill="p.primary" />
        <circle cx="160" cy="154" r="9" :fill="p.soft" />
        <circle cx="120" cy="20" r="6" :fill="p.soft" />
        <circle cx="160" cy="16" r="6" :fill="p.soft" />
        <circle cx="200" cy="20" r="6" :fill="p.soft" />
        <circle cx="262" cy="140" r="16" :fill="p.accent" opacity=".35" />
        <circle cx="54" cy="60" r="10" :fill="p.accent" opacity=".35" />
      </g>

      <g v-else-if="cover.motif === 'target'">
        <circle cx="206" cy="92" r="66" :fill="p.soft" />
        <circle cx="206" cy="92" r="48" :fill="p.accent" />
        <circle cx="206" cy="92" r="30" :fill="p.soft" />
        <circle cx="206" cy="92" r="13" :fill="p.primary" />
        <path d="M58 150 L198 98" :stroke="p.primary" stroke-width="6" stroke-linecap="round" />
        <path d="M58 150 L46 140 M58 150 L48 162" :stroke="p.primary" stroke-width="6" stroke-linecap="round" />
        <rect x="40" y="30" width="62" height="10" rx="5" :fill="p.primary" opacity=".55" />
        <rect x="40" y="48" width="40" height="10" rx="5" :fill="p.primary" opacity=".3" />
      </g>

      <g v-else>
        <rect v-for="(x, i) in [40, 102, 164, 226]" :key="x" :x="x" y="26" width="54" height="128" rx="8" :fill="p.soft" :opacity="i === 3 ? 1 : 0.55" />
        <rect x="48" y="38" width="38" height="22" rx="4" :fill="p.primary" />
        <rect x="48" y="66" width="38" height="22" rx="4" :fill="p.primary" />
        <rect x="48" y="94" width="38" height="22" rx="4" :fill="p.primary" />
        <rect x="110" y="38" width="38" height="22" rx="4" :fill="p.primary" />
        <rect x="110" y="66" width="38" height="22" rx="4" :fill="p.accent" />
        <rect x="172" y="38" width="38" height="22" rx="4" :fill="p.accent" />
        <rect x="234" y="38" width="38" height="22" rx="4" :fill="p.primary" />
        <path d="M246 49 l6 6 l12 -12" fill="none" :stroke="p.soft" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius);
  background: var(--mint);
}
.cover img,
.cover .art {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.5s var(--ease-out);
}
</style>
