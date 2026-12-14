<script setup lang="ts">
import type { CalendarEventKind, CalendarResponse } from '~~/shared/types/editor'
import {
  cursorOf, dayHeading, dayKey, gridRange, groupByDay, CAL_KINDS, monthTitle, shiftMonth, type MonthCursor,
} from '~/utils/calendar'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Calendário' })

const api = useAdminApi()
const narrow = useNarrowScreen(768)

const today = ref(dayKey(new Date()))
const cursor = ref<MonthCursor>(cursorOf(today.value))
const range = computed(() => gridRange(cursor.value))
const title = computed(() => monthTitle(cursor.value))

const { data, status, error, refresh } = await useAsyncData<CalendarResponse>(
  'admin-calendar',
  () => api.get<CalendarResponse>('/calendar', { query: { start: range.value.start, end: range.value.end } }),
  { server: false, watch: [range], default: () => ({ events: [] }) },
)

// Filtros por tipo (todos ligados no início).
const hidden = ref<Set<CalendarEventKind>>(new Set())
function toggleKind(kind: CalendarEventKind) {
  const next = new Set(hidden.value)
  if (!next.delete(kind)) next.add(kind)
  hidden.value = next
}
const events = computed(() => (data.value?.events ?? []).filter((e) => !hidden.value.has(e.kind)))
const byDay = computed(() => groupByDay(events.value))

function go(delta: number) {
  cursor.value = shiftMonth(cursor.value, delta)
}
function goToday() {
  today.value = dayKey(new Date())
  cursor.value = cursorOf(today.value)
}

// "+N": lista do dia num drawer.
const openDay = ref<string | null>(null)
const dayEvents = computed(() => (openDay.value ? byDay.value.get(openDay.value) ?? [] : []))
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') openDay.value = null
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
watch(cursor, () => { openDay.value = null })
</script>

<template>
  <div class="cal-page">
    <AdminPageHeader title="Calendário" subtitle="Publicações, agendamentos e execuções previstas de agentes e fluxos (horário de Brasília).">
      <template #actions>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="status === 'pending'" @click="refresh()">
          <AppIcon name="refresh-cw" :size="14" /> Atualizar
        </button>
      </template>
    </AdminPageHeader>

    <div class="nav">
      <div class="nav-btns">
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Mês anterior" @click="go(-1)"><AppIcon name="chevron-left" :size="16" /></button>
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Próximo mês" @click="go(1)"><AppIcon name="chevron-right" :size="16" /></button>
        <button type="button" class="btn btn-ghost btn-sm" @click="goToday">Hoje</button>
      </div>
      <h2 class="month-title" aria-live="polite" data-testid="month-title">{{ title }}</h2>
    </div>

    <div class="filters" role="group" aria-label="Filtrar por tipo">
      <button
        v-for="m in CAL_KINDS"
        :key="m.kind"
        type="button"
        class="filter"
        :data-kind="m.kind"
        :aria-pressed="!hidden.has(m.kind)"
        @click="toggleKind(m.kind)"
      >
        <span class="dot" aria-hidden="true" />{{ m.label }}
      </button>
    </div>
    <p class="legend" aria-label="Legenda">
      <span v-for="m in CAL_KINDS" :key="m.kind" class="lg" :data-kind="m.kind"><AppIcon :name="m.icon" :size="12" />{{ m.label }}</span>
      <span class="lg proj"><span class="dash" aria-hidden="true" />Borda tracejada: previsto (agendamento por cron)</span>
    </p>

    <p v-if="error && !data?.events.length" class="notice" role="alert">
      Não foi possível carregar o calendário. {{ error.message }}
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </p>

    <AdminCalendarAgenda v-if="narrow" :by-day="byDay" :today="today" />
    <AdminCalendarMonth v-else :cursor="cursor" :by-day="byDay" :today="today" @open-day="openDay = $event" />

    <div v-if="openDay" class="drawer" role="dialog" aria-modal="false" :aria-label="`Eventos de ${dayHeading(openDay)}`" data-testid="day-drawer">
      <header>
        <h3>{{ dayHeading(openDay) }}</h3>
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Fechar" @click="openDay = null"><AppIcon name="x" :size="16" /></button>
      </header>
      <ul>
        <li v-for="e in dayEvents" :key="e.id"><AdminCalendarChip :event="e" show-subtitle /></li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.cal-page { display: grid; gap: 14px; min-width: 0; }
.nav { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.nav-btns { display: flex; gap: 6px; }
.month-title { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.02em; }
.filters { display: flex; flex-wrap: wrap; gap: 6px; }
.filter { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border: 1px solid #c9d0ca; border-radius: 999px; background: var(--white); font-size: 13px; font-weight: 600; color: var(--ink); }
.filter[aria-pressed='false'] { opacity: 0.55; text-decoration: line-through; }
.filter:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: var(--c, #1f7a3a); }
[data-kind='published'] { --c: #1f7a3a; }
[data-kind='scheduled'] { --c: #1f4b99; }
[data-kind='agent_run'] { --c: #6b3fa0; }
[data-kind='workflow_run'] { --c: #a85a00; }
[data-kind='waiting_approval'] { --c: #b42318; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0; font-size: 12.5px; color: var(--muted); }
.lg { display: inline-flex; align-items: center; gap: 5px; }
.lg[data-kind] { color: var(--c); font-weight: 600; }
.dash { width: 18px; height: 10px; border: 1px dashed var(--muted); border-radius: 3px; }
.notice { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0; padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--a-radius); background: var(--white); }
.drawer { position: fixed; z-index: 40; top: 0; right: 0; bottom: 0; display: grid; grid-template-rows: auto 1fr; gap: 10px; width: min(380px, 100vw); padding: 16px; background: var(--white); border-left: 1px solid var(--line); box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12); overflow-y: auto; }
.drawer header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.drawer h3 { margin: 0; font-size: 15px; font-weight: 700; text-transform: capitalize; }
.drawer ul { display: grid; gap: 6px; align-content: start; margin: 0; padding: 0; list-style: none; }
</style>
