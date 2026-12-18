// Utilitários puros dos fluxos de agentes (sem auto-imports: testáveis em Node).
import type { IconName } from './icons'
import type {
  ApprovalActor,
  SimulationDecision,
  SimulationPathItem,
  SimulationScenario,
  WorkflowCondition,
  WorkflowConfig,
  WorkflowConfigField,
  ImageQuality,
  WorkflowStepEstimate,
  WorkflowDetail,
  WorkflowEffort,
  WorkflowEstimate,
  WorkflowInput,
  WorkflowKind,
  WorkflowMode,
  WorkflowOperator,
  WorkflowRunListItem,
  WorkflowStepInput,
  WorkflowStepKind,
  WorkflowStepRun,
  WorkflowTemplate,
  WorkflowTransition,
  WorkflowVariable,
} from '~~/shared/types/workflows'
import type { Persona, PersonaMode } from '~~/shared/types/personas'
import { cronProblem } from './cron'
import { effectivePersonaCategory, personaAllowsCategory } from './personas'
import { PROVIDER_LABEL } from './agents'
import { slugify } from './markdown'

// ---------- Catálogo local (fallback até o GET /workflows/step-kinds responder) ----------

export interface KindMeta {
  label: string
  icon: IconName
  description: string
}

export const KIND_META: Record<WorkflowKind, KindMeta> = {
  research: { label: 'Pesquisa', icon: 'search', description: 'Pesquisa o tema e guarda as notas.' },
  draft: { label: 'Rascunho', icon: 'file-text', description: 'Escreve o artigo a partir das notas.' },
  rewrite: { label: 'Reescrita', icon: 'pencil', description: 'Reescreve o artigo seguindo as instruções.' },
  image: { label: 'Capa', icon: 'image', description: 'Gera a imagem de capa do artigo.' },
  review: { label: 'Revisão', icon: 'circle-check', description: 'Dá uma nota e um feedback ao artigo.' },
  approval: { label: 'Aprovação manual', icon: 'user-check', description: 'Pausa o fluxo até a decisão do admin.' },
  publish: { label: 'Publicação', icon: 'send', description: 'Salva o artigo com o status escolhido.' },
}

export const KIND_ORDER: WorkflowKind[] = ['research', 'draft', 'rewrite', 'image', 'review', 'approval', 'publish']

export const kindLabel = (kind: WorkflowKind, kinds: WorkflowStepKind[] = []): string =>
  kinds.find((k) => k.kind === kind)?.label ?? KIND_META[kind]?.label ?? kind

export const kindIcon = (kind: WorkflowKind): IconName => KIND_META[kind]?.icon ?? 'bot'

export const kindNeedsAgent = (kind: WorkflowKind, kinds: WorkflowStepKind[] = []): boolean =>
  kinds.find((k) => k.kind === kind)?.needs_agent ?? (kind === 'research' || kind === 'draft' || kind === 'rewrite' || kind === 'review')

// ---------- Chaves das etapas ----------

export const STEP_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/

/** "Deixar apelativo!" -> "deixar_apelativo". Primeiro caractere sempre uma letra. */
export function stepKeyFromName(name: string): string {
  let key = slugify(name ?? '').replace(/-/g, '_').replace(/[^a-z0-9_]/g, '')
  if (!/^[a-z]/.test(key)) key = `etapa${key ? `_${key}` : ''}`
  key = key.slice(0, 40).replace(/_+$/, '')
  return key || 'etapa'
}

/** Acrescenta sufixo `_2`, `_3`… até a chave não colidir (respeitando o limite de 40). */
export function uniqueStepKey(base: string, existing: string[]): string {
  const root = (base || 'etapa').slice(0, 40)
  if (!existing.includes(root)) return root
  for (let n = 2; n < 1000; n++) {
    const suffix = `_${n}`
    const candidate = `${root.slice(0, 40 - suffix.length)}${suffix}`
    if (!existing.includes(candidate)) return candidate
  }
  return root.slice(0, 36) + '_999'
}

export const stepKeyProblem = (key: string): string | null =>
  STEP_KEY_RE.test(key) ? null : 'Use letras minúsculas, números e _ (começando por letra, até 40).'

// ---------- Condições ----------

export const VAR_LABEL: Record<WorkflowVariable, string> = {
  score: 'nota',
  approved: 'aprovado',
  word_count: 'palavras',
  has_cover: 'tem capa',
  iteration: 'voltas',
}

export const OP_LABEL: Record<WorkflowOperator, string> = {
  '>=': '≥',
  '>': '>',
  '<=': '≤',
  '<': '<',
  '==': '=',
  '!=': '≠',
}

export const CONDITION_VARS = Object.keys(VAR_LABEL) as WorkflowVariable[]
export const CONDITION_OPS = Object.keys(OP_LABEL) as WorkflowOperator[]
export const BOOL_VARS: WorkflowVariable[] = ['approved', 'has_cover']

export const isBoolVar = (v: WorkflowVariable) => BOOL_VARS.includes(v)

/** "nota ≥ 80", "aprovado = sim" ou "senão". */
export function conditionLabel(when: WorkflowCondition | null): string {
  if (!when) return 'senão'
  const value = typeof when.value === 'boolean' ? (when.value ? 'sim' : 'não') : String(when.value)
  return `${VAR_LABEL[when.var] ?? when.var} ${OP_LABEL[when.op] ?? when.op} ${value}`
}

export interface DiagramStep {
  key: string
  name: string
  kind: WorkflowKind
  config?: WorkflowConfig
  transitions?: WorkflowTransition[]
  agent?: { provider?: string; model?: string; name?: string } | null
  agent_id?: number | null
}

const destinations = (steps: DiagramStep[]) => new Map(steps.map((s, i) => [s.key, i]))

/** Transições da etapa em ordem, já com o texto do ramo ("nota ≥ 80 → Publicar"). */
export interface FlowBranch {
  fromKey: string
  fromIndex: number
  /** `end` quando termina o fluxo. */
  toKey: string
  toIndex: number | null
  label: string
  /** Volta para uma etapa anterior (ou para si mesma). */
  loop: boolean
}

export function flowBranches(steps: DiagramStep[]): FlowBranch[] {
  const index = destinations(steps)
  const out: FlowBranch[] = []
  steps.forEach((step, i) => {
    for (const t of step.transitions ?? []) {
      const toIndex = t.goto === 'end' ? null : (index.get(t.goto) ?? null)
      const loop = toIndex !== null && toIndex <= i
      const target = toIndex !== null ? steps[toIndex] : null
      const name = t.goto === 'end' ? 'Fim' : (target?.name ?? t.goto)
      const max = target ? effectiveMaxVisits(target) : null
      out.push({
        fromKey: step.key,
        fromIndex: i,
        toKey: t.goto,
        toIndex,
        label: `${conditionLabel(t.when)} → ${name}${loop && max ? ` · máx ${max}x` : ''}`,
        loop,
      })
    }
  })
  return out
}

export const loopBranches = (steps: DiagramStep[]) => flowBranches(steps).filter((b) => b.loop)

/** `config.max_visits` (default 3, entre 1 e 10). */
export function effectiveMaxVisits(step: DiagramStep): number {
  const raw = Number(step.config?.max_visits)
  return Number.isInteger(raw) && raw >= 1 && raw <= 10 ? raw : 3
}

// ---------- Resumos para os cartões ----------

const PUBLISH_STATUS_LABEL: Record<string, string> = {
  published: 'Publica direto',
  review: 'Envia para revisão',
  draft: 'Salva como rascunho',
}

/** Resumo curto da config, por kind. '' quando não há o que resumir. */
export function configSummary(step: DiagramStep, kinds: WorkflowStepKind[] = []): string {
  const cfg = step.config ?? {}
  const field = (name: string) => kinds.find((k) => k.kind === step.kind)?.config_fields.find((f) => f.name === name)
  switch (step.kind) {
    case 'draft': {
      const words = Number(cfg.target_words)
      const f = field('target_words') as WorkflowConfigField | undefined
      const min = f?.min ?? 300
      const max = f?.max ?? 5000
      if (!Number.isInteger(words)) return 'Tamanho padrão'
      if (words < min || words > max) return `${words} palavras (fora do intervalo)`
      return `${words.toLocaleString('pt-BR')} palavras`
    }
    case 'image': {
      const model = String(cfg.model ?? 'gpt-image-2.5-flare')
      const size = String(cfg.size ?? '1536x1024')
      const style = String(cfg.style ?? '').trim()
      return [model, size, style ? `estilo: ${style}` : ''].filter(Boolean).join(' · ')
    }
    case 'review': {
      const f = field('threshold')
      const threshold = Number.isInteger(Number(cfg.threshold)) ? Number(cfg.threshold) : Number(f?.default ?? 80)
      return `Nota mínima ${threshold}`
    }
    case 'approval':
      return approvalSummary(cfg)
    case 'publish':
      return PUBLISH_STATUS_LABEL[String(cfg.status ?? 'published')] ?? 'Publica direto'
    case 'rewrite':
      return 'Segue as instruções'
    case 'research':
      return 'Guarda as notas'
    default:
      return ''
  }
}

export const APPROVAL_ON_TIMEOUT_OPTIONS = [
  { value: 'review', label: 'Envia para revisão' },
  { value: 'approve', label: 'Segue como aprovado' },
]

/** Prazo da aprovação manual: inteiro 1–720 ou `null` (sem prazo). */
export function approvalTimeoutHours(cfg: WorkflowConfig | undefined): number | null {
  const raw = cfg?.timeout_hours
  if (raw === undefined || raw === null || raw === '') return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 1 && n <= 720 ? n : null
}

/** "Espera até 48 h e depois envia para revisão" (ou "segue como aprovado", ou sem prazo). */
export function approvalSummary(cfg: WorkflowConfig | undefined): string {
  const hours = approvalTimeoutHours(cfg)
  const after = cfg?.on_timeout === 'approve' ? 'segue como aprovado' : 'envia para revisão'
  return hours === null
    ? `Espera sem prazo e depois ${after}`
    : `Espera até ${hours} h e depois ${after}`
}

export const approvalOnTimeout = (cfg: WorkflowConfig | undefined): 'approve' | 'review' =>
  cfg?.on_timeout === 'approve' ? 'approve' : 'review'

export function agentSummary(step: DiagramStep): string {
  // Etapas que não usam agente têm um rótulo próprio em vez de "Sem agente".
  if (step.kind === 'image') return 'Usa a chave da OpenAI'
  if (step.kind === 'approval') return 'Decisão do admin'
  if (step.kind === 'publish') return 'Automático'
  if (!step.agent) return 'Sem agente'
  const provider = PROVIDER_LABEL[String(step.agent.provider)] ?? String(step.agent.provider ?? '')
  return [provider, step.agent.model].filter(Boolean).join(' · ')
}

// ---------- Formulário do editor ----------

export interface WorkflowFormStep extends WorkflowStepInput {
  /** UI: a chave foi editada à mão (para de acompanhar o nome). */
  keyTouched?: boolean
}

export interface WorkflowFormState {
  name: string
  description: string
  is_active: boolean
  mode: WorkflowMode
  topics: string[]
  category_id: number | null
  default_tags: string[]
  persona_mode: PersonaMode
  persona_id: number | null
  persona_category_id: number | null
  cron_expression: string
  steps: WorkflowFormStep[]
}

export const emptyWorkflowForm = (): WorkflowFormState => ({
  name: '',
  description: '',
  is_active: true,
  mode: 'new',
  topics: [],
  category_id: null,
  default_tags: [],
  persona_mode: 'none',
  persona_id: null,
  persona_category_id: null,
  cron_expression: '',
  steps: [],
})

export function defaultStepConfig(kind: WorkflowKind, kinds: WorkflowStepKind[] = []): WorkflowConfig {
  const config: WorkflowConfig = kind === 'approval' ? { timeout_hours: null, on_timeout: 'review' } : {}
  for (const field of kinds.find((k) => k.kind === kind)?.config_fields ?? []) {
    if (field.default !== undefined && field.default !== null) config[field.name] = field.default
  }
  return config
}

export function createStepForm(
  kind: WorkflowKind,
  kinds: WorkflowStepKind[],
  existingKeys: string[],
  opts: { name?: string; key?: string; agentId?: number | null } = {},
): WorkflowFormStep {
  const name = opts.name ?? kindLabel(kind, kinds) ?? KIND_META[kind]?.label ?? kind
  const base = opts.key ?? stepKeyFromName(name)
  return {
    key: uniqueStepKey(base, existingKeys),
    name,
    kind,
    agent_id: opts.agentId ?? null,
    instructions: '',
    config: defaultStepConfig(kind, kinds),
    transitions: [],
  }
}

export const cloneStepForm = (step: WorkflowFormStep): WorkflowFormStep => ({
  ...step,
  config: { ...step.config },
  transitions: (step.transitions ?? []).map((t) => ({ when: t.when ? { ...t.when } : null, goto: t.goto })),
})

export function workflowToForm(w: WorkflowDetail): WorkflowFormState {
  return {
    name: w.name,
    description: w.description ?? '',
    is_active: w.is_active,
    mode: w.mode ?? 'new',
    topics: [...(w.topics ?? [])],
    category_id: w.category?.id ?? null,
    default_tags: [...(w.default_tags ?? [])],
    persona_mode: w.persona_mode ?? 'none',
    persona_id: w.persona_id ?? w.persona?.id ?? null,
    persona_category_id: w.persona_category_id ?? w.persona_category?.id ?? null,
    cron_expression: w.cron_expression ?? '',
    steps: (w.steps ?? []).map((s) => cloneStepForm({
      key: s.key,
      name: s.name,
      kind: s.kind,
      agent_id: s.agent_id,
      instructions: s.instructions ?? '',
      config: { ...(s.config ?? {}) },
      transitions: (s.transitions ?? []).map((t) => ({ when: t.when ? { ...t.when } : null, goto: t.goto })),
    })),
  }
}

export function templateToForm(template: WorkflowTemplate, kinds: WorkflowStepKind[] = []): WorkflowFormState {
  const w = template.workflow
  const existing: string[] = []
  const steps: WorkflowFormStep[] = (w.steps ?? []).map((s) => {
    const formStep: WorkflowFormStep = {
      key: s.key || stepKeyFromName(s.name ?? ''),
      name: s.name ?? kindLabel(s.kind, kinds),
      kind: s.kind,
      agent_id: s.agent_id ?? null,
      instructions: s.instructions ?? '',
      config: { ...(s.config ?? {}) },
      transitions: (s.transitions ?? []).map((t) => ({ when: t.when ? { ...t.when } : null, goto: t.goto })),
    }
    existing.push(formStep.key)
    return formStep
  })
  return {
    name: w.name ?? '',
    description: w.description ?? '',
    is_active: w.is_active ?? true,
    mode: w.mode ?? 'new',
    topics: [...(w.topics ?? [])],
    category_id: w.category_id ?? null,
    default_tags: [...(w.default_tags ?? [])],
    persona_mode: w.persona_mode ?? 'none',
    persona_id: w.persona_id ?? null,
    persona_category_id: w.persona_category_id ?? null,
    cron_expression: w.cron_expression ?? '',
    steps,
  }
}

const cleanConfig = (config: WorkflowConfig): WorkflowConfig => {
  const out: WorkflowConfig = {}
  for (const [k, v] of Object.entries(config ?? {})) if (v !== undefined && v !== null) out[k] = v
  return out
}

export function buildWorkflowPayload(form: WorkflowFormState): WorkflowInput {
  return {
    name: form.name.trim(),
    description: form.description.trim(),
    is_active: form.is_active,
    mode: form.mode,
    topics: [...form.topics],
    category_id: form.category_id,
    default_tags: [...form.default_tags],
    persona_mode: form.persona_mode,
    // Só o campo do modo escolhido vale; os outros vão limpos.
    persona_id: form.persona_mode === 'fixed' ? form.persona_id : null,
    persona_category_id: form.persona_mode === 'random' ? form.persona_category_id : null,
    cron_expression: form.cron_expression.trim(),
    steps: form.steps.map((s) => ({
      key: s.key.trim(),
      name: s.name.trim(),
      kind: s.kind,
      agent_id: s.kind === 'approval' ? null : s.agent_id,
      instructions: s.instructions.trim(),
      config: cleanConfig(s.config),
      transitions: (s.transitions ?? []).map((t) => ({
        when: t.when ? { var: t.when.var, op: t.when.op, value: t.when.value } : null,
        goto: t.goto,
      })),
    })),
  }
}

export interface WorkflowFormErrors {
  form: Record<string, string>
  /** Índice da etapa -> campo -> mensagem. */
  steps: Record<number, Record<string, string>>
}

/** Validação local (espelha o 422 do backend) para poupar uma ida ao servidor. */
export function validateWorkflowForm(form: WorkflowFormState, kinds: WorkflowStepKind[] = [], personas: Persona[] = []): WorkflowFormErrors {
  const formErrors: Record<string, string> = {}
  const steps: Record<number, Record<string, string>> = {}
  const stepErrors = (i: number) => (steps[i] ??= {})

  if (!form.name.trim()) formErrors.name = 'Informe o nome do fluxo.'
  const cron = cronProblem(form.cron_expression.trim())
  if (cron) formErrors.cron_expression = cron
  else if (form.cron_expression.trim() && !form.topics.length) formErrors.topics = 'Um fluxo agendado precisa de pelo menos um tema.'

  if (form.persona_mode === 'fixed') {
    const chosen = personas.find((p) => p.id === form.persona_id)
    if (!form.persona_id) formErrors.persona_id = 'Escolha a persona.'
    else if (chosen && !personaAllowsCategory(chosen, form.category_id)) formErrors.persona_id = `${chosen.name} não assina a categoria do fluxo.`
  } else if (form.persona_mode === 'random' && effectivePersonaCategory(form.persona_category_id, form.category_id) == null) {
    formErrors.persona_category_id = 'Escolha uma categoria para o sorteio (ou defina a categoria do fluxo).'
  }

  if (!form.steps.length) formErrors.steps = 'Adicione pelo menos uma etapa.'
  else if (form.steps.length > 12) formErrors.steps = 'Um fluxo pode ter no máximo 12 etapas.'

  const seen = new Set<string>()
  form.steps.forEach((step, i) => {
    const key = step.key.trim()
    const keyProblem = stepKeyProblem(key)
    if (keyProblem) stepErrors(i).key = keyProblem
    else if (seen.has(key)) stepErrors(i).key = 'Já existe outra etapa com esta chave.'
    seen.add(key)
    if (!step.name.trim()) stepErrors(i).name = 'Informe o nome da etapa.'
    if (kindNeedsAgent(step.kind, kinds) && !step.agent_id) stepErrors(i).agent_id = 'Escolha o agente desta etapa.'

    const meta = kinds.find((k) => k.kind === step.kind)
    if (!meta && !KIND_META[step.kind]) stepErrors(i).kind = 'Tipo de etapa inválido.'
    for (const field of meta?.config_fields ?? []) {
      if (step.kind === 'approval' && ['timeout_hours', 'on_timeout', 'max_visits'].includes(field.name)) continue
      const value = step.config?.[field.name]
      if (value === undefined || value === null || value === '') {
        if (field.type === 'int' && field.default === undefined) stepErrors(i)[`config.${field.name}`] = 'Campo obrigatório.'
        continue
      }
      if (field.type === 'int') {
        const n = Number(value)
        if (!Number.isInteger(n)) stepErrors(i)[`config.${field.name}`] = 'Use um número inteiro.'
        else if (field.min !== undefined && n < field.min) stepErrors(i)[`config.${field.name}`] = `Mínimo de ${field.min}.`
        else if (field.max !== undefined && n > field.max) stepErrors(i)[`config.${field.name}`] = `Máximo de ${field.max}.`
      } else if (field.type === 'enum' && field.options?.length && !field.options.includes(String(value))) {
        stepErrors(i)[`config.${field.name}`] = 'Opção inválida.'
      }
    }
    if (step.kind === 'approval') {
      const rawTimeout = step.config?.timeout_hours
      if (rawTimeout !== undefined && rawTimeout !== null && rawTimeout !== '') {
        const n = Number(rawTimeout)
        if (!Number.isInteger(n)) stepErrors(i)['config.timeout_hours'] = 'Use um número inteiro.'
        else if (n < 1) stepErrors(i)['config.timeout_hours'] = 'Mínimo de 1.'
        else if (n > 720) stepErrors(i)['config.timeout_hours'] = 'Máximo de 720.'
      }
      const onTimeout = step.config?.on_timeout
      if (onTimeout !== undefined && onTimeout !== null && onTimeout !== '' && !['approve', 'review'].includes(String(onTimeout))) {
        stepErrors(i)['config.on_timeout'] = 'Opção inválida.'
      }
    }
    const maxVisits = step.config?.max_visits
    if (maxVisits !== undefined) {
      const n = Number(maxVisits)
      if (!Number.isInteger(n) || n < 1 || n > 10) stepErrors(i)['config.max_visits'] = 'Use entre 1 e 10.'
    }

    const keys = new Set(form.steps.map((s) => s.key.trim()))
    ;(step.transitions ?? []).forEach((t, ti) => {
      if (t.goto !== 'end' && !keys.has(t.goto.trim())) {
        stepErrors(i)[`transitions.${ti}`] = 'A condição aponta para uma etapa que não existe.'
      }
      if (t.when) {
        if (!CONDITION_VARS.includes(t.when.var)) stepErrors(i)[`transitions.${ti}`] = 'Variável inválida.'
        else if (!CONDITION_OPS.includes(t.when.op)) stepErrors(i)[`transitions.${ti}`] = 'Operador inválido.'
        else if (isBoolVar(t.when.var) && typeof t.when.value !== 'boolean') stepErrors(i)[`transitions.${ti}`] = 'Use sim ou não.'
        else if (!isBoolVar(t.when.var) && typeof t.when.value !== 'number') stepErrors(i)[`transitions.${ti}`] = 'Use um número.'
      }
    })
  })

  return { form: formErrors, steps }
}

const STEP_FIELD_RE = /^steps\.(\d+)\.(.+)$/

/** Separa os erros 422 do backend (`steps.N.campo`) para o fluxo e para o cartão certo. */
export function mapWorkflowFieldErrors(fields: Record<string, string>): WorkflowFormErrors {
  const form: Record<string, string> = {}
  const steps: Record<number, Record<string, string>> = {}
  for (const [field, message] of Object.entries(fields)) {
    const m = STEP_FIELD_RE.exec(field)
    if (m) {
      const index = Number(m[1])
      ;(steps[index] ??= {})[m[2]!] = message
    } else {
      form[field] = message
    }
  }
  return { form, steps }
}

/** `problems` do backend agrupados por `step_key`. */
export function problemsByStep(problems: { step_key: string | null; message: string }[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  for (const p of problems) if (p.step_key) out[p.step_key] = out[p.step_key] ? `${out[p.step_key]} ${p.message}` : p.message
  return out
}

export const workflowKindsFromSteps = (steps: { kind: WorkflowKind }[]): WorkflowKind[] => steps.map((s) => s.kind)

// ---------- Execuções ----------

export const STEP_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  running: 'Rodando',
  waiting: 'Aguardando aprovação',
  succeeded: 'Ok',
  failed: 'Falhou',
  skipped: 'Pulada',
}

export const APPROVAL_DECISION_LABEL: Record<string, string> = {
  approve: 'Aprovado',
  changes: 'Ajustes solicitados',
  reject: 'Rejeitado',
  timeout_approve: 'Aprovado por prazo',
  timeout_review: 'Prazo expirado: enviado para revisão',
}

export function decisionLabel(decision: string | null | undefined): string {
  if (!decision) return 'Sem decisão'
  return APPROVAL_DECISION_LABEL[decision] ?? decision
}

/** Nome legível de quem decidiu; `null`/vazio = decidido automaticamente por prazo. */
export function actorLabel(actor: ApprovalActor | null | undefined): string {
  if (actor === null || actor === undefined) return ''
  if (typeof actor === 'string') return actor.trim()
  return (actor.name ?? actor.email ?? '').trim()
}

export const OUTCOME_LABEL: Record<string, string> = {
  published: 'Publicado',
  scheduled: 'Agendado',
  review: 'Em revisão',
  draft: 'Rascunho',
  nothing_to_refresh: 'Nada para atualizar',
  loop_limit: 'Limite de passos atingido',
}

export const isWorkflowRunActive = (run: Pick<WorkflowRunListItem, 'status'>) => run.status === 'pending' || run.status === 'running'
export const canCancelWorkflowRun = (run: Pick<WorkflowRunListItem, 'status'>) => run.status === 'pending'
export const canRetryWorkflowRun = (run: Pick<WorkflowRunListItem, 'status'>) => run.status === 'failed' || run.status === 'cancelled'

/** Espera entre consultas: 3 s, 6 s, 12 s… até 30 s. */
export function pollDelay(attempt: number, base = 3000, max = 30_000): number {
  const n = Math.max(0, Math.floor(attempt))
  return Math.min(max, base * 2 ** Math.min(n, 10))
}

/** StepRuns agrupadas por `step_key`, na ordem das voltas. */
export function groupStepRuns(runs: WorkflowStepRun[] = []): Record<string, WorkflowStepRun[]> {
  const out: Record<string, WorkflowStepRun[]> = {}
  for (const run of runs) (out[run.step_key] ??= []).push(run)
  for (const list of Object.values(out)) list.sort((a, b) => a.iteration - b.iteration)
  return out
}

export const latestStepRun = (runs: WorkflowStepRun[] | undefined): WorkflowStepRun | null => runs?.at(-1) ?? null

/**
 * Status exibido no diagrama de execução: registrado, "rodando" na etapa atual
 * ou "pendente"; ao terminar, etapa sem registro foi pulada.
 */
export function diagramStepStatus(
  stepKey: string,
  runs: WorkflowStepRun[] | undefined,
  opts: { runStatus: string; currentStep: string | null },
): string {
  const last = latestStepRun(runs)
  if (last) return last.status
  if (opts.runStatus === 'waiting' && opts.currentStep === stepKey) return 'waiting'
  if (opts.runStatus === 'running' && opts.currentStep === stepKey) return 'running'
  if (opts.runStatus === 'pending' || opts.runStatus === 'running' || opts.runStatus === 'waiting') return 'pending'
  return 'skipped'
}

export const iterationLabel = (run: WorkflowStepRun | null) => (run ? `${run.iteration}ª volta` : '')

/** Primeira etapa a abrir no detalhe da execução: falhou; senão, rodando; senão, nenhuma. */
export function defaultRunStepKey(run: { status: string; current_step: string | null; steps: WorkflowStepRun[] }): string | null {
  // Uma etapa pode ter várias voltas: vale o status da última.
  const latest = new Map<string, WorkflowStepRun>()
  for (const stepRun of run.steps) latest.set(stepRun.step_key, stepRun)
  const statuses = [...latest.values()].reverse()
  const failed = statuses.find((s) => s.status === 'failed')
  if (failed) return failed.step_key
  const running = statuses.find((s) => s.status === 'running')
  if (running) return running.step_key
  const waiting = statuses.find((s) => s.status === 'waiting')
  if (waiting) return waiting.step_key
  if ((run.status === 'running' || run.status === 'waiting') && run.current_step) return run.current_step
  return null
}

export interface WorkflowErrorInfo {
  message: string
  /** Ação em outra tela (ex.: cadastrar a chave que falta). */
  link?: { href: string; label: string }
}

const ERROR_PROVIDER_LABEL: Record<string, string> = { openai: 'OpenAI', anthropic: 'Anthropic' }

/** Provedor citado no texto cru do erro ("... provider 'openai'"). */
export function providerFromError(error: string | null | undefined): string | null {
  const match = /provider\s*['"]?([a-z0-9_-]+)/i.exec(error ?? '')
  return match?.[1]?.toLowerCase() ?? null
}

/** Código estável a partir do texto cru, para erros de etapa (que não trazem `error_code`). */
export function inferWorkflowErrorCode(error: string | null | undefined): string | null {
  const text = (error ?? '').toLowerCase()
  if (!text) return null
  if (text.includes('credential_missing') || text.includes('no api key') || text.includes('api key configured')) return 'credential_missing'
  if (text.includes('no_credit') || text.includes('sem crédito na api')) return 'no_credit'
  if (text.includes('no_article_yet') || text.includes('no article')) return 'no_article_yet'
  if (text.includes('worker_stopped') || text.includes('worker stopped')) return 'worker_stopped'
  if (text.includes('step_failed') || text.includes('step failed')) return 'step_failed'
  return null
}

/**
 * Mensagem em pt-BR para o erro de uma execução/etapa. O texto original é
 * preservado à parte pela UI (em "Detalhes técnicos"). `code` manda; sem ele,
 * o código é inferido do texto.
 */
export function describeWorkflowError(
  error: string | null | undefined,
  code?: string | null,
  opts: { kind?: WorkflowKind } = {},
): WorkflowErrorInfo | null {
  const text = error?.trim() ?? ''
  if (!text && !code) return null
  const resolved = code || inferWorkflowErrorCode(error)
  const provider = providerFromError(error)
  const providerName = provider ? (ERROR_PROVIDER_LABEL[provider] ?? provider) : null
  switch (resolved) {
    case 'credential_missing': {
      const target = opts.kind === 'image' ? 'gerar capas' : 'continuar a execução'
      return {
        message: providerName
          ? `Cadastre a chave da ${providerName} em Chaves de API para ${target}.`
          : `Cadastre a chave de API do provedor em Chaves de API para ${target}.`,
        link: { href: '/admin/chaves', label: 'Abrir Chaves de API' },
      }
    }
    case 'no_credit': {
      const name = /API da (\w+)/.exec(text)?.[1]
      return { message: `Acabou o crédito na API${name ? ` da ${name}` : ''} ou o limite de gastos foi atingido. Recarregue o saldo e tente de novo.` }
    }
    case 'no_article_yet':
      return { message: 'Ainda não há artigo nesta execução. Uma etapa anterior precisa gerar o texto.' }
    case 'step_failed':
      return { message: 'Uma etapa falhou e interrompeu o fluxo. Veja o detalhe da etapa.' }
    case 'worker_stopped':
      return { message: 'A execução foi interrompida pelo worker. Tente de novo.' }
    default:
      return { message: text || 'A execução falhou.' }
  }
}

// ---------- Simulação ----------

export const DECISION_OPTIONS: { value: SimulationDecision; label: string }[] = [
  { value: 'approve', label: 'Aprovar' },
  { value: 'changes', label: 'Pedir ajustes' },
  { value: 'reject', label: 'Rejeitar' },
  { value: 'timeout', label: 'Expirar' },
]

export const defaultScenario = (): SimulationScenario => ({
  review_scores: [85], approvals: ['approve'], has_cover: true, penalties: 0,
})

export const SCENARIO_PRESETS: { key: string; label: string; scores: number[] }[] = [
  { key: 'all-approved', label: 'Tudo aprovado', scores: [90] },
  { key: 'fixed', label: 'Reprovado e corrigido', scores: [62, 86] },
  { key: 'always-failed', label: 'Sempre reprovado', scores: [50] },
]

/** Destaque do diagrama: visitas por etapa e arestas percorridas. */
export interface DiagramHighlight {
  /** `step_key` -> números das visitas. */
  visits: Record<string, number[]>
  /** Arestas `de→para` percorridas (`para` pode ser `end`). */
  edges: string[]
}

export const edgeId = (from: string, to: string) => `${from}→${to}`

export function highlightFromPath(path: SimulationPathItem[]): DiagramHighlight {
  const visits: Record<string, number[]> = {}
  const edges = new Set<string>()
  for (const item of path) {
    ;(visits[item.step_key] ??= []).push(item.visit)
    edges.add(edgeId(item.step_key, item.next))
  }
  return { visits, edges: [...edges] }
}

export const visitsLabel = (visits: number[] | undefined) => (visits ?? []).join(',')

// ---------- Custo ----------

/** "US$ 0,42"; abaixo de 1 centavo mostra 4 casas ("US$ 0,0042"). Sem valor: "-". */
export function formatUsd(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '-'
  const n = Number(value)
  if (!Number.isFinite(n)) return '-'
  const digits = n > 0 && n < 0.01 ? 4 : 2
  return `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

/** "US$ 0,42 – 0,71"; mínimo e máximo iguais viram um valor só. */
export function formatUsdRange(min: string | number | null | undefined, max: string | number | null | undefined): string {
  const lo = formatUsd(min)
  const hi = formatUsd(max)
  if (lo === '-' || hi === '-') return lo === '-' ? hi : lo
  if (lo === hi) return lo
  return `${lo} – ${hi.replace('US$ ', '')}`
}

/** Preço em USD por 1M de tokens (entrada / saída). Espelha `TEXT_RATES` do backend, só para o seletor. */
export const MODEL_PRICES: Record<string, [string, string]> = {
  'claude-opus-5-5': ['4', '20'],
  'claude-sonnet-5-5': ['2', '10'],
  'claude-haiku-5-5': ['0,10', '0,50'],
  'claude-opus-4-6': ['5', '25'],
  'claude-sonnet-4-6': ['3', '15'],
  'claude-haiku-4-5': ['1', '5'],
  'gpt-5.4': ['2,50', '15'],
  'gpt-5.4-mini': ['0,75', '4,50'],
  'gpt-5.4-nano': ['0,20', '1,25'],
  'gpt-image-2': ['5', '30'],
  'gpt-image-2.5-flare': ['5', '30'],
}

const CLAUDE_ID = /^claude-(opus|sonnet|haiku)-(\d+)-(\d+)$/

/** "claude-sonnet-5-5" -> "Claude Sonnet 5.5"; ids desconhecidos voltam como estão. */
export function modelLabel(model: string): string {
  const m = CLAUDE_ID.exec(model)
  if (!m) return model
  return `Claude ${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}.${m[3]}`
}

/** "US$ 2 / US$ 10 por 1M"; vazio quando o preço é desconhecido. */
export function modelPriceLabel(model: string): string {
  const price = MODEL_PRICES[model]
  return price ? `US$ ${price[0]} / US$ ${price[1]} por 1M` : ''
}

export const STEP_EFFORT_OPTIONS: { value: WorkflowEffort; label: string }[] = [
  { value: 'low', label: 'Baixo' },
  { value: 'medium', label: 'Médio' },
  { value: 'high', label: 'Alto' },
  { value: 'xhigh', label: 'Muito alto' },
]
export const effortLabel = (effort: string | null | undefined): string =>
  STEP_EFFORT_OPTIONS.find((o) => o.value === effort)?.label ?? effort ?? ''

export const IMAGE_QUALITY_OPTIONS: { value: ImageQuality; label: string }[] = [
  { value: 'low', label: 'Baixa' },
  { value: 'medium', label: 'Média (padrão)' },
  { value: 'high', label: 'Alta' },
  { value: 'auto', label: 'Automática' },
]

/** Etapas em que o modelo e o esforço do agente podem ser trocados. */
export const MODEL_OVERRIDE_KINDS: WorkflowKind[] = ['research', 'draft', 'rewrite', 'review']
/** Campos que o painel desenha à parte (não entram no laço genérico de `config_fields`). */
export const CUSTOM_CONFIG_FIELDS = ['model', 'effort', 'quality']

export const estimateByKey = (estimate: WorkflowEstimate | null): Record<string, WorkflowStepEstimate> =>
  Object.fromEntries((estimate?.steps ?? []).map((s) => [s.key, s]))

/** "≈ US$ 0,12", ou "sem preço" quando o modelo é desconhecido. */
export const stepCostLabel = (e: Pick<WorkflowStepEstimate, 'usd'>): string => (e.usd === null ? 'sem preço' : `≈ ${formatUsd(e.usd)}`)

/** Custo real de uma execução: "US$ 0,58" ou "US$ 0,58 (parcial)". */
export function runCostLabel(cost: string | number | null | undefined, partial?: boolean): string {
  const base = formatUsd(cost)
  return base !== '-' && partial ? `${base} (parcial)` : base
}
