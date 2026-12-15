// Utilitários puros dos agentes de IA (sem auto-imports: testáveis em Node).
import type { AgentEffort, Execution, Job, ProviderName, PublishMode } from '~~/shared/types/agents'

export const MODEL_HINTS: Record<ProviderName, string> = {
  anthropic: 'Deve começar com "claude-", por exemplo claude-sonnet-5-5.',
  openai: 'Deve começar com "gpt-" ou "o" + número, por exemplo gpt-5.4.',
}

/**
 * Valida o id personalizado do modelo com o `pattern` que o backend envia em `/agents/providers`
 * (a fonte da verdade). Sem `pattern` (ou regex que o JS não entenda) não há validação no cliente.
 */
export function modelProblem(provider: ProviderName, model: string, pattern?: string | null): string | null {
  const m = model.trim()
  if (!m) return 'Informe o id do modelo.'
  if (!pattern) return null
  let re: RegExp
  try {
    re = new RegExp(pattern)
  } catch {
    return null
  }
  return re.test(m) ? null : `Id inválido para este provedor. ${MODEL_HINTS[provider]}`
}

export const EFFORT_OPTIONS: { value: AgentEffort; label: string; help: string }[] = [
  { value: 'low', label: 'Baixo', help: 'Mais rápido e barato; para temas simples.' },
  { value: 'medium', label: 'Médio', help: 'Equilíbrio entre custo e profundidade.' },
  { value: 'high', label: 'Alto', help: 'Mais raciocínio e pesquisa; recomendado para artigos.' },
  { value: 'xhigh', label: 'Máximo', help: 'O mais profundo e o mais caro; use em pautas complexas.' },
]

export const PUBLISH_MODE_LABEL: Record<PublishMode, string> = { review: 'Revisão', publish: 'Publica direto' }

export const DEFAULT_INSTRUCTIONS = `Você escreve para o blog do Grupo Enriquecedor, que ajuda empresas a estruturar o processo comercial e a gestão de vendas.

Público: donos de empresa, gestores e líderes comerciais de pequenas e médias empresas.

Tom e estilo:
- Português do Brasil, direto e prático, sem jargão desnecessário.
- Foco em processo comercial, gestão de vendas, metas, funil e rotina do time.
- Estrutura clara: introdução curta, subtítulos, passos aplicáveis e conclusão com próximo passo.

Regras:
- Não invente dados, números, estudos ou casos. Se não houver fonte, não afirme.
- Cite as fontes consultadas.
- Evite promessas de resultado, clichês de autoajuda e texto genérico que serviria para qualquer empresa.`

// ---------- Execuções ----------

/** "2 min 05 s" entre início e fim; vazio sem início. Sem fim, mede até `now` (execução em andamento). */
export function formatDuration(startedAt: string | null, finishedAt: string | null, now: number = Date.now()): string {
  if (!startedAt) return ''
  const start = new Date(startedAt).getTime()
  const end = finishedAt ? new Date(finishedAt).getTime() : now
  if (Number.isNaN(start) || Number.isNaN(end)) return ''
  const s = Math.max(0, Math.round((end - start) / 1000))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

export const isJobActive = (j: Pick<Job, 'status'>) => j.status === 'pending' || j.status === 'running'
export const canCancelJob = (j: Pick<Job, 'status'>) => j.status === 'pending' // o backend só cancela execuções na fila
export const canRetryJob = (j: Pick<Job, 'status'>) => j.status === 'failed' || j.status === 'cancelled'

export const TRIGGER_LABEL: Record<string, string> = { manual: 'Manual', scheduled: 'Agendada', recurring: 'Recorrente' }

export const PROVIDER_LABEL: Record<string, string> = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI (GPT)' }

export const isExecutionActive = (e: Pick<Execution, 'status'>) => e.status === 'pending' || e.status === 'running' || e.status === 'waiting'
/** Página do fluxo ou do agente que originou a execução. */
export const sourcePath = (e: Pick<Execution, 'type' | 'source_id'>) => (e.type === 'workflow' ? `/admin/fluxos/${e.source_id}` : `/admin/agentes/${e.source_id}`)
