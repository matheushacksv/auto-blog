<script setup lang="ts">
import type { CalendarEvent } from '~~/shared/types/editor'
import { dayHeading } from '~/utils/calendar'

/** Visão em lista, agrupada por dia, para telas estreitas (sem grade e sem rolagem lateral). */
const props = defineProps<{ byDay: Map<string, CalendarEvent[]>; today: string }>()
const days = computed(() => [...props.byDay.entries()].sort(([a], [b]) => a.localeCompare(b)))
</script>

<template>
  <div class="agenda">
    <p v-if="!days.length" class="none" role="status">Nenhum evento neste período.</p>
    <section v-for="[key, list] in days" :key="key" class="day" :class="{ today: key === today }" :data-day="key">
      <h3>{{ dayHeading(key) }}<span v-if="key === today" class="hoje"> · hoje</span></h3>
      <ul>
        <li v-for="e in list" :key="e.id"><AdminCalendarChip :event="e" show-subtitle /></li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.agenda { display: grid; gap: 14px; min-width: 0; }
.day { display: grid; gap: 6px; min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: var(--a-radius); background: var(--white); }
.day.today { border-color: var(--forest); }
h3 { margin: 0; font-size: 13.5px; font-weight: 700; text-transform: capitalize; }
.hoje { color: var(--forest); text-transform: none; }
ul { display: grid; gap: 5px; margin: 0; padding: 0; list-style: none; }
.none { margin: 0; padding: 14px; border: 1px dashed #c9d0ca; border-radius: var(--a-radius); color: var(--muted); font-size: 14px; }
</style>
