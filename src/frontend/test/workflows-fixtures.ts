import type {
  WorkflowDetail, WorkflowKind, WorkflowListItem, WorkflowRunDetail, WorkflowRunListItem,
  WorkflowStep, WorkflowStepKind, WorkflowStepRun, WorkflowTemplate,
} from '../shared/types/workflows'

const maxVisitsField = { name: 'max_visits', type: 'int' as const, label: 'Máximo de visitas', default: 3, min: 1, max: 10 }

export const stepKindsFx = (withMaxVisits = true): WorkflowStepKind[] => [
  { kind: 'research', label: 'Pesquisa', description: 'Pesquisa o tema e guarda as notas.', needs_agent: true, needs_article: false, terminal: false, config_fields: withMaxVisits ? [maxVisitsField] : [], vars: [] },
  {
    kind: 'draft',
    label: 'Rascunho',
    description: 'Escreve o artigo a partir das notas.',
    needs_agent: true,
    needs_article: false,
    terminal: false,
    config_fields: [{ name: 'target_words', type: 'int', label: 'Palavras alvo', default: 1200, min: 300, max: 5000 }, ...(withMaxVisits ? [maxVisitsField] : [])],
    vars: ['word_count'],
  },
  { kind: 'rewrite', label: 'Reescrita', description: 'Reescreve o artigo.', needs_agent: true, needs_article: true, terminal: false, config_fields: withMaxVisits ? [maxVisitsField] : [], vars: ['word_count'] },
  {
    kind: 'image',
    label: 'Capa',
    description: 'Gera a capa.',
    needs_agent: false,
    needs_article: true,
    terminal: false,
    config_fields: [
      { name: 'model', type: 'str', label: 'Modelo', default: 'gpt-image-2.5-flare' },
      { name: 'style', type: 'str', label: 'Estilo', default: '' },
      { name: 'size', type: 'enum', label: 'Tamanho', default: '1536x1024', options: ['1536x1024', '1024x1024', '1024x1536'] },
      ...(withMaxVisits ? [maxVisitsField] : []),
    ],
    vars: ['has_cover'],
  },
  {
    kind: 'review',
    label: 'Revisão',
    description: 'Dá uma nota ao artigo.',
    needs_agent: true,
    needs_article: true,
    terminal: false,
    config_fields: [{ name: 'threshold', type: 'int', label: 'Nota mínima', default: 80, min: 0, max: 100 }, ...(withMaxVisits ? [maxVisitsField] : [])],
    vars: ['score', 'approved'],
  },
  {
    kind: 'approval',
    label: 'Aprovação manual',
    description: 'Pausa o fluxo até a decisão do admin.',
    needs_agent: false,
    needs_article: true,
    terminal: false,
    config_fields: [
      { name: 'timeout_hours', type: 'int', label: 'Prazo (horas)', default: null, min: 1, max: 720 },
      { name: 'on_timeout', type: 'enum', label: 'Ao expirar', default: 'review', options: ['approve', 'review'] },
      ...(withMaxVisits ? [maxVisitsField] : []),
    ],
    vars: ['approved'],
  },
  {
    kind: 'publish',
    label: 'Publicação',
    description: 'Salva o artigo.',
    needs_agent: false,
    needs_article: true,
    terminal: true,
    config_fields: [{ name: 'status', type: 'enum', label: 'Status', default: 'published', options: ['published', 'review', 'draft'] }, ...(withMaxVisits ? [maxVisitsField] : [])],
    vars: [],
  },
]

export const stepFx = (over: Partial<WorkflowStep> = {}): WorkflowStep => ({
  id: 11,
  position: 0,
  key: 'pesquisa',
  name: 'Pesquisa',
  kind: 'research',
  agent_id: 1,
  agent: { id: 1, name: 'Redator de vendas', provider: 'anthropic', model: 'claude-opus-5-5' },
  instructions: '',
  config: {},
  transitions: [],
  ...over,
})

export const workflowFx = (over: Partial<WorkflowDetail> = {}): WorkflowDetail => ({
  id: 1,
  name: 'Fluxo completo',
  description: 'Pesquisa, escreve, revisa e publica.',
  is_active: true,
  mode: 'new',
  topics: ['Funil de vendas', 'Cadência'],
  category: { id: 3, name: 'Vendas', slug: 'vendas' },
  default_tags: ['vendas'],
  cron_expression: '0 9 * * 1',
  next_run_at: '2026-12-14T12:00:00Z',
  created_by: { id: 1, name: 'Ana Souza' },
  created_at: '2026-12-01T12:00:00Z',
  updated_at: '2026-12-10T12:00:00Z',
  last_run: null,
  problems: [],
  steps: [
    stepFx(),
    stepFx({ id: 12, position: 1, key: 'rascunho', name: 'Rascunho', kind: 'draft', config: { target_words: 1200 } }),
    stepFx({
      id: 13,
      position: 2,
      key: 'revisao',
      name: 'Revisão',
      kind: 'review',
      config: { threshold: 80 },
      transitions: [
        { when: { var: 'score', op: '>=', value: 80 }, goto: 'publicar' },
        { when: null, goto: 'rascunho' },
      ],
    }),
    stepFx({ id: 14, position: 3, key: 'publicar', name: 'Publicar', kind: 'publish', agent_id: null, agent: null, config: { status: 'published' } }),
  ],
  ...over,
})

export const kindsOf = (steps: { kind: WorkflowKind }[]): WorkflowKind[] => steps.map((s) => s.kind)

export const workflowListFx = (over: Partial<WorkflowListItem> = {}): WorkflowListItem => {
  const { steps, ...rest } = workflowFx()
  return {
    ...rest,
    step_count: steps.length,
    kinds: kindsOf(steps),
    ...over,
  }
}

export const stepRunFx = (over: Partial<WorkflowStepRun> = {}): WorkflowStepRun => ({
  id: 101,
  step_key: 'pesquisa',
  step_name: 'Pesquisa',
  kind: 'research',
  iteration: 1,
  status: 'succeeded',
  summary: 'Pesquisa concluída',
  output: { notes: 'Notas: funil em três etapas.' },
  error: null,
  input_tokens: 120,
  output_tokens: 340,
  model_used: 'claude-opus-5-5',
  started_at: '2026-12-11T12:00:00Z',
  finished_at: '2026-12-11T12:01:00Z',
  ...over,
})

export const runFx = (over: Partial<WorkflowRunListItem> = {}): WorkflowRunListItem => ({
  id: 5,
  workflow: { id: 1, name: 'Fluxo completo' },
  trigger: 'manual',
  topic: 'Funil de vendas',
  scheduled_for: null,
  status: 'running',
  outcome: null,
  current_step: 'rascunho',
  started_at: '2026-12-11T12:00:00Z',
  finished_at: null,
  created_at: '2026-12-11T11:59:00Z',
  article: null,
  error: null,
  error_code: null,
  input_tokens: 120,
  output_tokens: 340,
  created_by: { id: 1, name: 'Ana Souza' },
  ...over,
})

export const runDetailFx = (over: Partial<WorkflowRunDetail> = {}): WorkflowRunDetail => {
  const workflow = workflowFx()
  return {
    ...runFx(),
    steps: [stepRunFx()],
    workflow_steps: workflow.steps,
    final_score: null,
    refresh: null,
    previous_article: null,
    ...over,
  }
}

export const templateFx = (over: Partial<WorkflowTemplate> = {}): WorkflowTemplate => ({
  key: 'completo',
  name: 'Fluxo completo',
  description: 'Pesquisa, escreve, revisa e publica.',
  workflow: {
    name: 'Fluxo completo',
    description: 'Modelo completo',
    is_active: true,
    mode: 'new',
    topics: ['Funil de vendas'],
    category_id: null,
    default_tags: [],
    cron_expression: '',
    steps: [
      { key: 'pesquisa', name: 'Pesquisa', kind: 'research', agent_id: null, instructions: '', config: {}, transitions: [] },
      { key: 'rascunho', name: 'Rascunho', kind: 'draft', agent_id: null, instructions: '', config: { target_words: 1200 }, transitions: [] },
      { key: 'publicar', name: 'Publicar', kind: 'publish', agent_id: null, instructions: '', config: { status: 'published' }, transitions: [] },
    ],
  },
  ...over,
})
