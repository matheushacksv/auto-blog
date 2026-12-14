<script setup lang="ts">
import type { CalendarEvent } from '~~/shared/types/editor'
import { MAX_CHIPS_PER_DAY, monthGrid, WEEKDAYS, type MonthCursor } from '~/utils/calendar'

/** Grade do mês (7 colunas, dom–sáb). Até 3 chips por dia; o resto vira "+N" (abre a lista do dia). */
const props = defineProps<{ cursor: MonthCursor; byDay: Map<string, CalendarEvent[]>; today: string }>()
const emit = defineEmits<{ 'open-day': [key: string] }>()
const cells = computed(() => monthGrid(props.cursor))
</script>

<template>
  <div class="month" role="grid" aria-label="Calendário do mês">
    <div class="head" role="row">
      <span v-for="w in WEEKDAYS" :key="w" role="columnheader">{{ w }}</span>
    </div>
    <div class="grid">
      <div
        v-for="c in cells"
        :key="c.key"
        class="cell"
        :class="{ out: !c.inMonth, today: c.key === today }"
        role="gridcell"
        :data-day="c.key"
      >
        <span class="n">{{ c.day }}</span>
        <ul class="list">
          <li v-for="e in (byDay.get(c.key) ?? []).slice(0, MAX_CHIPS_PER_DAY)" :key="e.id"><AdminCalendarChip :event="e" /></li>
        </ul>
        <button
          v-if="(byDay.get(c.key)?.length ?? 0) > MAX_CHIPS_PER_DAY"
          type="button"
          class="more"
          @click="emit('open-day', c.key)"
        >+{{ byDay.get(c.key)!.length - MAX_CHIPS_PER_DAY }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.month { border: 1px solid var(--line); border-radius: var(--a-radius); background: var(--white); overflow: hidden; }
.head { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); background: #f3f5f2; border-bottom: 1px solid var(--line); }
.head span { padding: 8px; font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--muted); text-align: center; }
.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.cell { display: grid; align-content: start; gap: 4px; min-width: 0; min-height: 112px; padding: 6px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.cell:nth-child(7n) { border-right: 0; }
.cell.out { background: #fafaf8; }
.cell.out .n { opacity: 0.45; }
.n { justify-self: start; min-width: 24px; padding: 1px 6px; border-radius: 999px; font-size: 12.5px; font-weight: 650; text-align: center; }
.cell.today .n { background: var(--forest); color: #fff; }
.list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; margin: 0; padding: 0; list-style: none; min-width: 0; }
.list > li { min-width: 0; }
.more { justify-self: start; padding: 1px 8px; border: 1px solid #c9d0ca; border-radius: 999px; background: var(--white); font-size: 12px; font-weight: 700; color: var(--ink); }
.more:hover { background: var(--mint); }
.more:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
</style>
