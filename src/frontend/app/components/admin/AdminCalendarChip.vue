<script setup lang="ts">
import type { CalendarEvent } from '~~/shared/types/editor'
import { CAL_KIND_BY_NAME, timeLabel } from '~/utils/calendar'

/** Evento do calendário: ícone e cor por tipo; projetado (cron) sai tracejado e com "previsto". */
const props = defineProps<{ event: CalendarEvent; showSubtitle?: boolean }>()
const meta = computed(() => CAL_KIND_BY_NAME[props.event.kind])
const tip = computed(() => [meta.value.label, props.event.title, props.event.subtitle, props.event.status, props.event.projected ? 'previsto' : null].filter(Boolean).join(' · '))
</script>

<template>
  <NuxtLink
    :to="event.link"
    class="chip"
    :class="{ projected: event.projected }"
    :data-kind="event.kind"
    :data-projected="event.projected ? 'true' : undefined"
    :title="tip"
  >
    <AppIcon :name="meta.icon" :size="12" />
    <span class="time">{{ timeLabel(event.at) }}</span>
    <span class="text">{{ event.title }}<span v-if="showSubtitle && event.subtitle" class="sub"> · {{ event.subtitle }}</span></span>
    <span v-if="event.projected" class="tag">previsto</span>
  </NuxtLink>
</template>

<style scoped>
.chip {
  --c: #1f7a3a; --bg: #e6f4ea;
  display: flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%; overflow: hidden; padding: 3px 7px;
  border: 1px solid var(--c); border-radius: 6px; background: var(--bg); color: var(--c);
  font-size: 12px; font-weight: 600; line-height: 1.3; text-decoration: none;
}
.chip[data-kind='scheduled'] { --c: #1f4b99; --bg: #e3edff; }
.chip[data-kind='agent_run'] { --c: #6b3fa0; --bg: #f0e8fa; }
.chip[data-kind='workflow_run'] { --c: #a85a00; --bg: #fdeeda; }
.chip[data-kind='waiting_approval'] { --c: #b42318; --bg: #fdecea; }
.chip.projected { border-style: dashed; background: transparent; }
.chip:hover { background: var(--bg); filter: brightness(0.97); }
.chip:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.time { flex: 0 0 auto; font-variant-numeric: tabular-nums; opacity: 0.85; }
.text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { font-weight: 500; opacity: 0.8; }
.tag { flex: 0 0 auto; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; opacity: 0.85; }
</style>
