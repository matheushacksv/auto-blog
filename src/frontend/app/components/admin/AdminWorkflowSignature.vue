<script setup lang="ts">
import type { AgentCategory } from '~~/shared/types/agents'
import type { Persona, PersonaMode } from '~~/shared/types/personas'
import { compatiblePersonas, effectivePersonaCategory, PERSONA_MODE_OPTIONS, randomPoolPersonas } from '~/utils/personas'

/**
 * Seção "Assinatura" do fluxo: quem assina os artigos gerados. Só apresenta e emite os campos;
 * a validação e o envio ficam no formulário do fluxo.
 */
const props = defineProps<{
  mode: PersonaMode
  personaId: number | null
  personaCategoryId: number | null
  /** Categoria do fluxo. */
  categoryId: number | null
  categories: AgentCategory[]
  personas: Persona[]
  errors?: Record<string, string>
}>()
const emit = defineEmits<{
  'update:mode': [PersonaMode]
  'update:personaId': [number | null]
  'update:personaCategoryId': [number | null]
}>()

const uid = useId()
const fixedOptions = computed(() => {
  const opts = compatiblePersonas(props.personas, props.categoryId).map((p) => ({ value: p.id, label: p.name }))
  // Persona já escolhida e hoje incompatível/inativa continua visível (o erro explica).
  const current = props.personas.find((p) => p.id === props.personaId)
  if (current && !opts.some((o) => o.value === current.id)) opts.push({ value: current.id, label: current.name })
  return opts
})
const categoryOptions = computed(() => props.categories.map((c) => ({ value: c.id, label: c.name })))
const poolCategoryId = computed(() => effectivePersonaCategory(props.personaCategoryId, props.categoryId))
const pool = computed(() => randomPoolPersonas(props.personas, poolCategoryId.value))
const hasCategory = computed(() => poolCategoryId.value != null)
const asMode = (v: string): PersonaMode => (v === 'fixed' || v === 'random' ? v : 'none')
</script>

<template>
  <div class="sig stack">
    <fieldset class="modes">
      <legend>Quem assina os artigos</legend>
      <label v-for="o in PERSONA_MODE_OPTIONS" :key="o.value" class="radio">
        <input type="radio" :name="`persona-mode-${uid}`" :value="o.value" :checked="mode === o.value" @change="emit('update:mode', asMode(o.value))">
        <span>{{ o.label }}</span>
      </label>
    </fieldset>

    <p v-if="mode === 'none'" class="hint">O artigo continua assinado pelo usuário que o publica.</p>

    <AdminField v-else-if="mode === 'fixed'" label="Persona" required :error="errors?.persona_id" hint="Mostra só as ativas que assinam a categoria do fluxo.">
      <AdminSelect
        :model-value="personaId"
        :options="fixedOptions"
        placeholder="Escolha uma persona"
        @update:model-value="emit('update:personaId', typeof $event === 'number' ? $event : null)"
      />
    </AdminField>

    <template v-else>
      <AdminField label="Categoria do sorteio" :error="errors?.persona_category_id" hint="Vazio: usa a categoria do fluxo.">
        <AdminSelect
          :model-value="personaCategoryId"
          :options="categoryOptions"
          placeholder="Categoria do fluxo"
          @update:model-value="emit('update:personaCategoryId', typeof $event === 'number' ? $event : null)"
        />
      </AdminField>
      <div class="pool" aria-live="polite">
        <p class="pool-title">Personas elegíveis</p>
        <p v-if="!hasCategory" class="hint">Escolha uma categoria para ver as personas.</p>
        <ul v-else-if="pool.length" class="people">
          <li v-for="p in pool" :key="p.id">
            <AuthorAvatar :name="p.name" :src="p.avatar_url" :focus="p.avatar_focus" :size="28" />
            <span>{{ p.name }}</span>
          </li>
        </ul>
        <p v-else class="hint empty" role="status">Nenhuma persona ligada a esta categoria</p>
        <p class="hint">Cada execução sorteia uma delas. Personas sem categoria definida não entram no sorteio.</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stack { display: grid; gap: 14px; min-width: 0; }
.modes { display: grid; gap: 8px; min-width: 0; padding: 0; border: 0; }
.modes legend { padding: 0; margin-bottom: 6px; font-size: 14px; font-weight: 600; }
.radio { display: flex; align-items: center; gap: 10px; min-height: 28px; font-size: 14px; }
.radio input { width: 18px; height: 18px; accent-color: var(--green); }
.hint { font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; }
.hint.empty { color: var(--a-warn); font-weight: 600; font-size: 13px; }
.pool { display: grid; gap: 8px; min-width: 0; }
.pool-title { font-size: 13px; font-weight: 650; }
.people { display: grid; gap: 6px; padding: 0; list-style: none; }
.people li { display: flex; align-items: center; gap: 10px; font-size: 14px; min-width: 0; overflow-wrap: anywhere; }
</style>
