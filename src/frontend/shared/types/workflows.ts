// Tipos dos fluxos de agentes (espelham /api/workflows, /api/workflow-runs).
// Contrato: docs/fluxos-de-agentes.md.
import type { CreatedBy, JobStatus } from './admin'
import type { Agent, AgentCategory } from './agents'
import type { PersonaMode, PersonaSummary, RunPersona } from './personas'
import type { PreviousArticle, RefreshReason, RunRefresh } from './search-console'

export type WorkflowKind = 'research' | 'draft' | 'rewrite' | 'image' | 'review' | 'approval' | 'publish'

/** Variáveis disponíveis nas condições. */
export type WorkflowVariable = 'score' | 'approved' | 'word_count' | 'has_cover' | 'iteration'

export type WorkflowOperator = '>=' | '>' | '<=' | '<' | '==' | '!='

/** Condição de uma transição. `null` em `when` = "senão". */
export interface WorkflowCondition {
  var: WorkflowVariable
  op: WorkflowOperator
  value: number | boolean
}

export interface WorkflowTransition {
  when: WorkflowCondition | null
  /** `key` de uma etapa ou `"end"`. */
  goto: string
}

export type WorkflowConfig = Record<string, unknown>

/** Corpo de uma etapa no POST/PATCH. */
export interface WorkflowStepInput {
  key: string
  name: string
  kind: WorkflowKind
  agent_id: number | null
  instructions: string
  config: WorkflowConfig
  transitions: WorkflowTransition[]
}

export interface WorkflowStepAgent {
  id: number
  name: string
  provider: Agent['provider']
  model: string
}

/** Etapa como o backend devolve (`StepOut`). */
export interface WorkflowStep extends WorkflowStepInput {
  id: number
  position: number
  agent: WorkflowStepAgent | null
}

/** Item de `GET /workflows/step-kinds`. */
export interface WorkflowConfigField {
  name: string
  type: 'int' | 'str' | 'enum'
  label: string
  default?: string | number | boolean | null
  min?: number
  max?: number
  options?: string[]
}

export interface WorkflowStepKind {
  kind: WorkflowKind
  label: string
  description: string
  needs_agent: boolean
  needs_article: boolean
  terminal: boolean
  config_fields: WorkflowConfigField[]
  vars: WorkflowVariable[]
}

export interface WorkflowProblem {
  code: string
  step_key: string | null
  message: string
}

export type WorkflowMode = 'new' | 'refresh'

/** Corpo de `POST /workflows` (e do PATCH, parcial). */
export interface WorkflowInput {
  name: string
  description?: string
  is_active?: boolean
  /** Opcional na leitura de templates antigos; o formulário sempre envia. */
  mode?: WorkflowMode
  topics?: string[]
  category_id?: number | null
  default_tags?: string[]
  persona_mode?: PersonaMode
  persona_id?: number | null
  persona_category_id?: number | null
  cron_expression?: string
  steps: WorkflowStepInput[]
}

export interface WorkflowPatch extends Partial<Omit<WorkflowInput, 'steps'>> {
  steps?: WorkflowStepInput[]
}

export type WorkflowRunStatus = JobStatus
export type WorkflowTrigger = 'manual' | 'scheduled' | 'recurring'
export type WorkflowOutcome = 'published' | 'scheduled' | 'review' | 'draft' | 'nothing_to_refresh' | null
export type WorkflowStepRunStatus = 'running' | 'waiting' | 'succeeded' | 'failed' | 'skipped'

export interface WorkflowArticleRef {
  id: number
  slug: string
  title: string
  status: string
}

/** `WorkflowRunListOut`. */
export interface WorkflowRunListItem {
  id: number
  workflow: { id: number; name: string }
  trigger: WorkflowTrigger
  topic: string
  scheduled_for: string | null
  status: WorkflowRunStatus
  outcome: WorkflowOutcome
  current_step: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
  article: WorkflowArticleRef | null
  /** Alvo de um fluxo de atualização, quando já foi escolhido. */
  target_article?: WorkflowArticleRef | null
  refresh_reason?: RefreshReason | null
  /** Resultado de refresh aguardando aplicar/descartar em /admin/revisao. */
  pending_refresh?: boolean
  error: string | null
  error_code: string | null
  input_tokens: number | null
  output_tokens: number | null
  /** Custo em USD (string decimal); ausente em backends antigos, `null` sem tokens/preço. */
  cost_usd?: string | null
  created_by?: CreatedBy | null
  /** Persona escolhida no início da execução (`context.persona_id`). */
  persona?: RunPersona | null
}

export type WorkflowRun = WorkflowRunListItem

/** `GET /workflows` (mini-diagrama pronto). */
export interface WorkflowListItem extends Workflow {
  step_count: number
  /** Kinds na ordem das etapas. */
  kinds: WorkflowKind[]
}

export interface Workflow {
  id: number
  name: string
  description: string
  is_active: boolean
  /** Ausente apenas em respostas de backends anteriores ao recurso de refresh. */
  mode?: WorkflowMode
  topics: string[]
  category: AgentCategory | null
  default_tags: string[]
  /** Ausentes em backends anteriores às personas. */
  persona_mode?: PersonaMode
  persona_id?: number | null
  persona_category_id?: number | null
  persona?: PersonaSummary | null
  persona_category?: AgentCategory | null
  cron_expression: string
  next_run_at: string | null
  /** Disjuntor: falhas definitivas seguidas e, se armou, quando e por quê. */
  consecutive_failures?: number
  paused_at?: string | null
  paused_reason?: string
  paused_link?: string
  created_by: CreatedBy | null
  created_at: string
  updated_at: string
  last_run: WorkflowRunListItem | null
  /** Ex.: etapa com agente excluído. */
  problems: WorkflowProblem[]
}

export interface WorkflowDetail extends Workflow {
  steps: WorkflowStep[]
}

/** `WorkflowTemplateOut`: `WorkflowIn` com `agent_id` nulo. */
export interface WorkflowTemplate {
  key: string
  name: string
  description: string
  workflow: WorkflowInput
}

export interface WorkflowArticleOutput {
  title?: string
  excerpt?: string
  content?: string
  meta_description?: string
  tags?: string[]
  sources?: string[]
}

/** Clichê de IA detectado na revisão, com a contagem de ocorrências. */
export interface WorkflowSlopHit {
  phrase?: string
  count?: number
}

/** Relatório de clichês gravado na etapa de revisão (`output.score` é a nota final). */
export interface WorkflowSlop {
  hits?: WorkflowSlopHit[]
  penalty?: number
  llm_score?: number
}

/** Menção a um concorrente bloqueado (`name` e quantas vezes aparece). */
export interface CompetitorMention {
  name: string
  count: number
}

export interface WorkflowReviewPenalties {
  slop?: number
  fact_check?: number
  experience?: number
  duplicate?: number
  competitors?: number
}

export interface WorkflowFactCheck {
  unsupported_claims?: string[]
}

export interface WorkflowDuplicateOf {
  title: string
  slug: string
}

export type ApprovalAction = 'approve' | 'changes' | 'reject'
export type ApprovalDecision = ApprovalAction | 'timeout_approve' | 'timeout_review'

/** Quem decidiu a aprovação manual: usuário do admin, ou `null` quando expirou por prazo. */
export type ApprovalActor = string | { id?: number; name?: string | null; email?: string | null }

export interface ApprovalArticleInput {
  title: string
  excerpt: string
  meta_description: string
  content: string
  tags: string[]
}

export interface ApprovalInput {
  action: ApprovalAction
  comment?: string
  article?: ApprovalArticleInput
  /** Só quando o revisor troca a assinatura; `null` = usuário (sem persona). */
  persona_id?: number | null
}

export interface WorkflowLastReview {
  approved?: boolean
  score?: number | null
  feedback?: string | null
  issues?: string[]
}

/** `StepRun.output` — os campos variam por kind. */
export interface WorkflowStepOutput {
  notes?: string
  article?: WorkflowArticleOutput
  cover_image_url?: string
  sources?: string[]
  media_id?: number
  prompt?: string
  score?: number
  approved?: boolean
  feedback?: string
  issues?: string[]
  slop?: WorkflowSlop
  penalties?: WorkflowReviewPenalties
  /** Menções a concorrentes bloqueados achadas no texto. */
  competitors?: CompetitorMention[]
  fact_check?: WorkflowFactCheck
  duplicate_of?: WorkflowDuplicateOf | null
  article_id?: number
  slug?: string
  status?: string
  /** Aprovação manual: decisão registrada no step run. */
  decided_by?: ApprovalActor | null
  decided_at?: string | null
  decision?: ApprovalDecision | string | null
  comment?: string | null
  last_review?: WorkflowLastReview | null
}

/** `StepRunOut`. */
export interface WorkflowStepRun {
  id: number
  step_key: string
  step_name: string
  kind: WorkflowKind
  iteration: number
  status: WorkflowStepRunStatus
  summary: string
  output: WorkflowStepOutput | null
  error: string | null
  input_tokens: number | null
  output_tokens: number | null
  model_used: string | null
  /** Custo em USD (string decimal), calculado do modelo e dos tokens; `null` sem preço. */
  cost_usd?: string | null
  started_at: string | null
  finished_at: string | null
}

export type CoverJobStatus = 'pending' | 'running' | 'done' | 'failed'

/** Trabalho de regeneração da capa (`POST /workflow-runs/{id}/cover`). */
export interface CoverJob {
  status: CoverJobStatus
  prompt: string
  error: string
  requested_at: string | null
  finished_at: string | null
}

/** Corpo de `POST /workflow-runs/{id}/cover`. */
export interface CoverRegenerateInput {
  /** Instruções extras para a nova capa (até 1000 caracteres). */
  prompt?: string
}

/** `WorkflowRunOut` (com as etapas executadas e o snapshot do fluxo). */
export interface WorkflowRunDetail extends WorkflowRunListItem {
  steps: WorkflowStepRun[]
  /** Snapshot do fluxo no momento da execução. */
  workflow_steps: WorkflowStep[]
  final_score: number | null
  /** `true` quando alguma etapa com tokens ficou sem preço (o total é parcial). */
  cost_partial?: boolean
  /** Contexto da atualização (fluxos `refresh`); `null` nos demais. */
  refresh: RunRefresh | null
  /** Texto anterior do artigo alvo, gravado ao aplicar a atualização. */
  previous_article: PreviousArticle | null
  /** Capa atual da execução (a regerada vence a das etapas). Ausente em backends antigos. */
  cover_image_url?: string | null
  cover_job?: CoverJob | null
  /** Concorrentes citados no artigo atual. Ausente em backends antigos (trate como vazio). */
  competitor_mentions?: CompetitorMention[]
}

/** Corpo de `POST /workflows/{id}/runs`. */
export interface WorkflowRunInput {
  topic?: string
  scheduled_for?: string
  /** Força o alvo em um fluxo `refresh`. */
  article_id?: number
}

// ---------- Simulação (POST /workflows/simulate) ----------
// Contrato: docs/editor-calendario-simulacao.md (B3).

export type SimulationDecision = 'approve' | 'changes' | 'reject' | 'timeout'

export interface SimulationScenario {
  review_scores: number[]
  approvals: SimulationDecision[]
  has_cover: boolean
  penalties: number
}

export interface SimulationRequest {
  steps: WorkflowStepInput[]
  mode: WorkflowMode
  scenario: SimulationScenario
}

export interface SimulationVars {
  score?: number
  approved?: boolean
  word_count?: number
  has_cover?: boolean
  iteration: number
}

export interface SimulationPathItem {
  index: number
  step_key: string
  step_name: string
  kind: WorkflowKind
  visit: number
  vars: SimulationVars
  decision: string | null
  /** `key` da próxima etapa ou `"end"`. */
  next: string
  reason: string
}

export type SimulationOutcome =
  | 'published' | 'scheduled' | 'review' | 'draft' | 'nothing_to_refresh' | 'loop_limit'

export interface SimulationResult {
  valid: boolean
  problems: WorkflowProblem[]
  path: SimulationPathItem[]
  outcome: SimulationOutcome
  summary: string
  warnings: string[]
}

// ---------- Estimativa de custo (POST /workflows/estimate) ----------
// Contrato: docs/custos-dos-fluxos.md.

export type WorkflowEffort = 'low' | 'medium' | 'high' | 'xhigh'
export type ImageQuality = 'low' | 'medium' | 'high' | 'auto'

export interface WorkflowEstimateRequest {
  steps: WorkflowStepInput[]
  mode: WorkflowMode
}

export interface WorkflowStepEstimate {
  key: string
  kind: WorkflowKind
  /** Modelo efetivo (override da etapa ou do agente); `null` em etapas sem modelo. */
  model: string | null
  effort: WorkflowEffort | null
  input_tokens: number
  output_tokens: number
  /** String decimal; `null` quando o modelo não tem preço conhecido. */
  usd: string | null
  /** `history` = média das últimas execuções; `default` = padrão sem histórico. */
  basis: 'history' | 'default'
  samples: number
  repeats: { min: number; max: number }
}

export interface WorkflowEstimate {
  steps: WorkflowStepEstimate[]
  total_min_usd: string
  total_max_usd: string
  notes: string[]
}
