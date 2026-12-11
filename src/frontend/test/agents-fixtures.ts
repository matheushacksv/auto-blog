import type { Agent, Credential, Job, ProviderCatalog } from '../shared/types/agents'

export const providersFx = (over: Partial<Record<'anthropic' | 'openai', boolean>> = {}): ProviderCatalog[] => [
  { provider: 'anthropic', label: 'Anthropic (Claude)', default_model: 'claude-opus-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], pattern: '^claude-[a-z0-9][a-z0-9.\\-]*$', has_credential: over.anthropic ?? true },
  { provider: 'openai', label: 'OpenAI (GPT)', default_model: 'gpt-5.4', models: ['gpt-5.4', 'gpt-5.4-mini'], pattern: '^(gpt-|o\\d)[a-z0-9.\\-]*$', has_credential: over.openai ?? false },
]

export const credentialFx = (provider: 'anthropic' | 'openai', hint = '…abcd'): Credential => ({
  provider, key_hint: hint, created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-10T12:00:00Z',
})

export const agentFx = (over: Partial<Agent> = {}): Agent => ({
  id: 1,
  name: 'Redator de vendas',
  description: 'Artigos de gestão comercial',
  instructions: 'Escreva com clareza.',
  language: 'pt-BR',
  topics: ['Funil de vendas', 'Cadência'],
  default_tags: ['vendas'],
  target_words: 1200,
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  effort: 'high',
  use_web_search: true,
  publish_mode: 'review',
  cron_expression: '0 9 * * 1',
  next_run_at: '2026-12-14T12:00:00Z',
  is_active: true,
  category: null,
  created_at: '2026-12-01T12:00:00Z',
  updated_at: '2026-12-01T12:00:00Z',
  ...over,
})

export const jobFx = (over: Partial<Job> = {}): Job => ({
  id: 1,
  agent_id: 1,
  agent_name: 'Redator de vendas',
  trigger: 'manual',
  topic: 'Funil de vendas',
  scheduled_for: null,
  publish_at: null,
  status: 'succeeded',
  attempts: 1,
  error: null,
  input_tokens: 1200,
  output_tokens: 3400,
  model_used: 'claude-opus-5-5',
  started_at: '2026-12-11T12:00:00Z',
  finished_at: '2026-12-11T12:02:05Z',
  created_at: '2026-12-11T11:59:00Z',
  article: null,
  ...over,
})
