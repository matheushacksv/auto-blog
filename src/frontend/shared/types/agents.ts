// Tipos dos agentes de IA, execuções e credenciais (espelham /api/agents, /api/jobs, /api/credentials).
import type { CreatedBy, JobStatus } from './admin'

export type ProviderName = 'anthropic' | 'openai'
export type AgentEffort = 'low' | 'medium' | 'high' | 'xhigh'
export type PublishMode = 'review' | 'publish'
export type JobTrigger = 'manual' | 'scheduled' | string

/** `GET /agents/providers`. `pattern` é a regex (string) que o backend usa para validar o id do modelo. */
export interface ProviderCatalog {
  provider: ProviderName
  label: string
  default_model: string
  models: string[]
  pattern?: string
  has_credential: boolean
}

export interface Credential {
  provider: ProviderName
  key_hint: string
  created_at: string
  updated_at: string
}

export interface AgentCategory {
  id: number
  name: string
  slug: string
  description?: string
}

export interface AgentDocument {
  id: number
  name: string
  size: number
}

export interface Agent {
  flow_only?: boolean
  documents?: AgentDocument[]
  id: number
  name: string
  description: string
  instructions: string
  language: string
  topics: string[]
  default_tags: string[]
  target_words: number
  provider: ProviderName
  model: string
  effort: AgentEffort
  use_web_search: boolean
  publish_mode: PublishMode
  cron_expression: string
  next_run_at: string | null
  /** Disjuntor: falhas definitivas seguidas e, se armou, quando e por quê. */
  consecutive_failures?: number
  paused_at?: string | null
  paused_reason?: string
  paused_link?: string
  is_active: boolean
  category: AgentCategory | null
  /** Informativo: o agente é da equipe, não de um usuário. */
  created_by?: CreatedBy | null
  created_at: string
  updated_at: string
}

/** Corpo de `POST /agents` (e do PATCH, parcial). */
export interface AgentPayload {
  flow_only?: boolean
  name: string
  description: string
  instructions: string
  language: string
  topics: string[]
  category_id: number | null
  default_tags: string[]
  target_words: number
  provider: ProviderName
  model: string
  effort: AgentEffort
  use_web_search: boolean
  publish_mode: PublishMode
  cron_expression: string
  is_active: boolean
}

export interface Job {
  id: number
  agent_id: number
  agent_name: string
  trigger: JobTrigger
  topic: string
  scheduled_for: string | null
  publish_at: string | null
  status: JobStatus
  attempts: number
  error: string | null
  input_tokens: number | null
  output_tokens: number | null
  model_used: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
  /** Informativo: quem disparou a execução. */
  created_by?: CreatedBy | null
  article: { id: number; slug: string; title: string; status?: string; published_at?: string | null } | null
}

export interface JobInput {
  topic?: string
  scheduled_for?: string
  publish_at?: string
}

export type ExecutionType = 'workflow' | 'agent'

/** `GET /executions`: runs de fluxos e jobs de agentes na mesma lista. */
export interface Execution {
  type: ExecutionType
  id: number
  source_id: number
  source_name: string
  topic: string
  status: JobStatus
  trigger: JobTrigger
  current_step: string | null
  outcome: string | null
  article: { id: number; slug: string; title: string; status: string } | null
  error: string
  input_tokens: number | null
  output_tokens: number | null
  /** Custo em USD (string decimal) quando há tokens; ausente em backends antigos. */
  cost_usd?: string | null
  scheduled_for: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
  url: string
}
