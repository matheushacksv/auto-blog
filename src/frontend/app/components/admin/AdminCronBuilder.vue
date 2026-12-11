<script setup lang="ts">
/**
 * Construtor de agendamento. `v-model` é a expressão cron de 5 campos ("" = desligado),
 * sempre em America/Sao_Paulo. Presets geram a expressão; "Avançado" aceita cron cru
 * (listas, intervalos e passos). Mostra a descrição, as próximas 3 execuções e o erro
 * (inclusive o intervalo mínimo de 1 hora, que o backend também valida).
 */
import { buildCron, cronProblem, defaultCronConfig, describeCron, nextOccurrences, parseCron, WEEKDAY_SHORT, WEEKDAY_NAMES, type CronConfig, type CronPreset } from '~/utils/cron'
import { formatDateTime } from '~/utils/admin'

const props = defineProps<{ modelValue: string; disabled?: boolean; error?: string | null }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const cfg = ref<CronConfig>(parseCron(props.modelValue))

// Mudança vinda de fora (formulário carregou): reinterpreta; ecos do próprio emit são ignorados.
watch(
  () => props.modelValue,
  (v) => {
    if (v !== buildCron(cfg.value)) cfg.value = parseCron(v)
  },
)

function update(patch: Partial<CronConfig>) {
  cfg.value = { ...cfg.value, ...patch }
  emit('update:modelValue', buildCron(cfg.value))
}

function setPreset(p: CronPreset) {
  // Ao ir para o avançado, parte da expressão atual para o usuário só ajustar.
  update({ preset: p, raw: p === 'custom' ? buildCron(cfg.value) || '0 9 * * 1' : cfg.value.raw, days: cfg.value.days.length ? cfg.value.days : [1] })
}

function toggleDay(d: number) {
  const days = cfg.value.days.includes(d) ? cfg.value.days.filter((x) => x !== d) : [...cfg.value.days, d]
  if (days.length) update({ days }) // pelo menos um dia
}

const PRESETS: { value: CronPreset; label: string }[] = [
  { value: 'off', label: 'Desligado' },
  { value: 'daily', label: 'Diário' },
  { value: 'weekdays', label: 'Dias úteis' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensal' },
  { value: 'custom', label: 'Avançado' },
]

const expression = computed(() => buildCron(cfg.value))
const problem = computed(() => cronProblem(expression.value))
const next = computed(() => (expression.value && !problem.value ? nextOccurrences(expression.value, 3) : []))
const uid = useId()
</script>

<template>
  <div class="cron">
    <div class="presets" role="radiogroup" aria-label="Frequência">
      <button
        v-for="p in PRESETS"
        :key="p.value"
        type="button"
        role="radio"
        class="preset"
        :aria-checked="cfg.preset === p.value"
        :disabled="disabled"
        @click="setPreset(p.value)"
      >
        {{ p.label }}
      </button>
    </div>

    <div v-if="cfg.preset !== 'off' && cfg.preset !== 'custom'" class="row">
      <div v-if="cfg.preset === 'weekly'" class="days" role="group" aria-label="Dias da semana">
        <button
          v-for="(n, d) in WEEKDAY_SHORT"
          :key="d"
          type="button"
          class="day"
          :aria-pressed="cfg.days.includes(d)"
          :aria-label="WEEKDAY_NAMES[d]"
          :disabled="disabled"
          @click="toggleDay(d)"
        >
          {{ n }}
        </button>
      </div>
      <label v-if="cfg.preset === 'monthly'" class="inline">
        <span>Dia do mês</span>
        <input
          class="a-control small"
          type="number"
          min="1"
          max="28"
          :value="cfg.monthDay"
          :disabled="disabled"
          @input="update({ monthDay: Math.min(28, Math.max(1, Number(($event.target as HTMLInputElement).value) || 1)) })"
        >
      </label>
      <label class="inline">
        <span>Horário (Brasília)</span>
        <input
          class="a-control small"
          type="time"
          :value="cfg.time"
          required
          :disabled="disabled"
          @input="($event.target as HTMLInputElement).value && update({ time: ($event.target as HTMLInputElement).value })"
        >
      </label>
    </div>
    <p v-if="cfg.preset === 'monthly'" class="hint">Até o dia 28, para rodar em todos os meses. Use "Avançado" para outros dias.</p>

    <div v-if="cfg.preset === 'custom'" class="adv">
      <label :for="`${uid}-raw`" class="inline col">
        <span>Expressão cron (minuto hora dia mês dia-da-semana)</span>
        <input
          :id="`${uid}-raw`"
          class="a-control mono"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="0 9 * * 1-5"
          :value="cfg.raw"
          :disabled="disabled"
          :aria-invalid="!!problem || !!error ? 'true' : undefined"
          @input="update({ raw: ($event.target as HTMLInputElement).value })"
        >
      </label>
      <p class="hint">Aceita listas (1,3), intervalos (1-5) e passos (*/2). Mínimo de 1 hora entre execuções.</p>
    </div>

    <p class="summary" aria-live="polite">
      <AppIcon name="clock" :size="16" />
      <strong data-testid="cron-description">{{ describeCron(expression) }}</strong>
      <code v-if="expression" class="expr" data-testid="cron-expression">{{ expression }}</code>
    </p>
    <p v-if="problem || error" class="err" role="alert" data-testid="cron-error">{{ problem || error }}</p>
    <div v-else-if="next.length" class="next">
      <span>Próximas execuções:</span>
      <ul>
        <li v-for="d in next" :key="d.toISOString()"><time :datetime="d.toISOString()">{{ formatDateTime(d.toISOString()) }}</time></li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.cron { display: grid; gap: 12px; }
.presets { display: flex; flex-wrap: wrap; gap: 8px; }
.preset, .day { min-height: 38px; padding: 6px 14px; border: 1px solid #c9d0ca; border-radius: 999px; background: var(--white); color: var(--ink); font: inherit; font-size: 14px; cursor: pointer; }
.preset:hover:not(:disabled), .day:hover:not(:disabled) { border-color: #9aa59d; }
.preset[aria-checked='true'], .day[aria-pressed='true'] { background: var(--forest); border-color: var(--forest); color: var(--white); font-weight: 600; }
.preset:focus-visible, .day:focus-visible { outline: 3px solid var(--green); outline-offset: 2px; }
.preset:disabled, .day:disabled { cursor: not-allowed; opacity: 0.6; }
.row { display: flex; flex-wrap: wrap; gap: 16px; align-items: end; }
.days { display: flex; gap: 6px; flex-wrap: wrap; }
.day { min-width: 48px; padding-inline: 10px; border-radius: var(--a-radius); }
.inline { display: grid; gap: 4px; font-size: 13px; font-weight: 600; color: var(--muted); }
.inline.col { max-width: 520px; }
.small { width: 140px; }
.mono { font-family: ui-monospace, monospace; }
.hint { margin: 0; font-size: 13px; color: var(--muted); }
.summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; font-size: 15px; }
.expr { padding: 2px 6px; border-radius: 4px; background: #f0f2ef; font-size: 13px; }
.err { margin: 0; font-size: 13px; font-weight: 600; color: var(--a-danger); }
.next { font-size: 13px; color: var(--muted); }
.next ul { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 4px 0 0; padding: 0; list-style: none; font-variant-numeric: tabular-nums; color: var(--ink); }
</style>
