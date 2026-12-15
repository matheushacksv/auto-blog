<script setup lang="ts">
const props = defineProps<{ sources: unknown }>()
const links = computed(() => sourceLinks(props.sources))
</script>

<template>
  <section v-if="links.length" class="sources" aria-labelledby="fontes-titulo">
    <h2 id="fontes-titulo">Fontes consultadas</h2>
    <ol>
      <li v-for="s in links" :key="s.url">
        <a :href="s.url" target="_blank" rel="noopener noreferrer nofollow">
          <span class="host">{{ s.host }}</span>
          <span class="url">{{ s.url }}</span>
          <AppIcon name="external-link" :size="14" />
        </a>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.sources {
  padding: 26px 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--white);
}
h2 {
  margin-bottom: 14px;
  font-size: 15px;
  font-weight: 700;
}
ol {
  display: grid;
  gap: 10px;
  padding-left: 1.2em;
  font-size: 14px;
}
li { min-width: 0; }
li::marker { color: var(--muted); }
a {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  color: var(--forest);
}
a:hover .host { text-decoration: underline; }
.host { font-weight: 600; flex-shrink: 0; }
.url {
  min-width: 0;
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
