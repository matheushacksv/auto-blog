<script setup lang="ts">
import type { TocItem } from '~/utils/markdown'

const props = defineProps<{ items: TocItem[] }>()

// Marca a seção em leitura: o último subtítulo que já passou do topo.
const active = ref<string | null>(null)

onMounted(() => {
  const headings = props.items
    .map((i) => document.getElementById(i.id))
    .filter((el): el is HTMLElement => !!el)
  if (!headings.length) return

  const visible = new Set<string>()
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target.id)
        else visible.delete(e.target.id)
      }
      const first = props.items.find((i) => visible.has(i.id))
      if (first) active.value = first.id
    },
    // Faixa de cima da tela: o subtítulo "vira o atual" ao chegar perto do topo.
    { rootMargin: '-90px 0px -65% 0px' },
  )
  for (const h of headings) io.observe(h)
  onBeforeUnmount(() => io.disconnect())
})
</script>

<template>
  <nav v-if="items.length > 1" class="toc" aria-labelledby="toc-titulo">
    <p id="toc-titulo" class="toc-title">Neste artigo</p>
    <ol>
      <li v-for="item in items" :key="item.id">
        <a :href="`#${item.id}`" :aria-current="active === item.id ? 'location' : undefined">{{ item.text }}</a>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.toc-title {
  margin-bottom: 14px;
  color: var(--forest);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.115em;
  text-transform: uppercase;
}
ol {
  display: grid;
  gap: 2px;
  padding: 0;
  list-style: none;
  border-left: 2px solid var(--line);
}
a {
  display: block;
  margin-left: -2px;
  padding: 7px 0 7px 16px;
  border-left: 2px solid transparent;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.4;
  transition: color 0.2s, border-color 0.2s;
}
a:hover { color: var(--ink); }
a[aria-current='location'] {
  border-left-color: var(--green);
  color: var(--forest);
  font-weight: 600;
}
</style>
