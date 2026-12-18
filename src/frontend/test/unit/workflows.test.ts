import { describe, expect, it } from 'vitest'
import type { WorkflowDetail, WorkflowStepKind, WorkflowStepRun, WorkflowTemplate } from '../../shared/types/workflows'
import {
  effortLabel, estimateByKey, formatUsd, formatUsdRange, modelLabel, modelPriceLabel, runCostLabel, stepCostLabel,
  agentSummary,
  buildWorkflowPayload,
  cloneStepForm,
  conditionLabel,
  configSummary,
  createStepForm,
  defaultRunStepKey,
  describeWorkflowError,
  diagramStepStatus,
  effectiveMaxVisits,
  inferWorkflowErrorCode,
  emptyWorkflowForm,
  flowBranches,
  groupStepRuns,
  kindLabel,
  loopBranches,
  mapWorkflowFieldErrors,
  pollDelay,
  problemsByStep,
  providerFromError,
  stepKeyFromName,
  stepKeyProblem,
  templateToForm,
  uniqueStepKey,
  validateWorkflowForm,
  workflowToForm,
  type WorkflowFormState,
  type WorkflowFormStep,
} from '../../app/utils/workflows'

const step = (over: Partial<WorkflowFormStep> = {}): WorkflowFormStep => ({
  key: 'pesquisa',
  name: 'Pesquisa',
  kind: 'research',
  agent_id: 1,
  instructions: '',
  config: {},
  transitions: [],
  ...over,
})

const form = (over: Partial<WorkflowFormState> = {}): WorkflowFormState => ({
  ...emptyWorkflowForm(),
  name: 'Fluxo completo',
  steps: [step()],
  ...over,
})

const kind = (over: Partial<WorkflowStepKind> = {}): WorkflowStepKind => ({
  kind: 'draft',
  label: 'Rascunho',
  description: 'Escreve o artigo.',
  needs_agent: true,
  needs_article: false,
  terminal: false,
  config_fields: [],
  vars: [],
  ...over,
})

describe('chave da etapa', () => {
  it('gera slug com _ a partir do nome', () => {
    expect(stepKeyFromName('Deixar apelativo!')).toBe('deixar_apelativo')
    expect(stepKeyFromName('Publicação final')).toBe('publicacao_final')
    expect(stepKeyFromName('  ')).toBe('etapa')
  })

  it('prefixo quando o nome começa com número', () => {
    expect(stepKeyFromName('3 dicas de vendas')).toBe('etapa_3_dicas_de_vendas')
  })

  it('respeita o limite de 40 e evita colisões', () => {
    expect(stepKeyFromName('a'.repeat(60))).toHaveLength(40)
    expect(uniqueStepKey('publicar', ['publicar'])).toBe('publicar_2')
    expect(uniqueStepKey('publicar', ['publicar', 'publicar_2'])).toBe('publicar_3')
    const long = uniqueStepKey('x'.repeat(40), ['x'.repeat(40)])
    expect(long).toHaveLength(40)
    expect(long.endsWith('_2')).toBe(true)
  })

  it('valida o formato do backend', () => {
    expect(stepKeyProblem('publicar')).toBeNull()
    expect(stepKeyProblem('etapa_2')).toBeNull()
    expect(stepKeyProblem('Publicar')).toContain('minúsculas')
    expect(stepKeyProblem('2etapa')).not.toBeNull()
    expect(stepKeyProblem('a'.repeat(41))).not.toBeNull()
  })
})

describe('rótulos de condição', () => {
  it('variável, operador e valor', () => {
    expect(conditionLabel({ var: 'score', op: '>=', value: 80 })).toBe('nota ≥ 80')
    expect(conditionLabel({ var: 'approved', op: '==', value: true })).toBe('aprovado = sim')
    expect(conditionLabel({ var: 'has_cover', op: '!=', value: false })).toBe('tem capa ≠ não')
    expect(conditionLabel(null)).toBe('senão')
  })

  it('ramos com destino, senão e limite de voltas em loops', () => {
    const steps = [
      { key: 'apelativo', name: 'Deixar apelativo', kind: 'rewrite' as const, config: { max_visits: 2 }, transitions: [] },
      { key: 'revisao', name: 'Revisão', kind: 'review' as const, config: {}, transitions: [] },
      {
        key: 'publicar',
        name: 'Publicar',
        kind: 'publish' as const,
        config: {},
        transitions: [
          { when: { var: 'score' as const, op: '>=' as const, value: 80 }, goto: 'publicar' },
          { when: null, goto: 'apelativo' },
          { when: { var: 'iteration' as const, op: '>' as const, value: 2 }, goto: 'end' },
        ],
      },
    ]
    // Publicar é a última: o ramo de volta para "apelativo" e o "end" entram como loops/fim.
    const branches = flowBranches(steps).filter((b) => b.fromKey === 'publicar')
    expect(branches.map((b) => b.label)).toEqual([
      'nota ≥ 80 → Publicar · máx 3x',
      'senão → Deixar apelativo · máx 2x',
      'voltas > 2 → Fim',
    ])
    expect(branches.map((b) => b.loop)).toEqual([true, true, false])
    expect(loopBranches(steps)).toHaveLength(2)
  })

  it('transição para frente não é loop e Fim não tem índice', () => {
    const steps = [
      { key: 'a', name: 'A', kind: 'research' as const, transitions: [{ when: null, goto: 'b' }] },
      { key: 'b', name: 'B', kind: 'publish' as const, transitions: [{ when: null, goto: 'end' }] },
    ]
    const [toB, toEnd] = flowBranches(steps)
    expect(toB).toMatchObject({ loop: false, toIndex: 1, label: 'senão → B' })
    expect(toEnd).toMatchObject({ loop: false, toIndex: null, label: 'senão → Fim' })
  })

  it('max_visits efetivo: default 3 e inválidos voltam a 3', () => {
    expect(effectiveMaxVisits({ key: 'x', name: 'X', kind: 'draft' })).toBe(3)
    expect(effectiveMaxVisits({ key: 'x', name: 'X', kind: 'draft', config: { max_visits: 7 } })).toBe(7)
    expect(effectiveMaxVisits({ key: 'x', name: 'X', kind: 'draft', config: { max_visits: 99 } })).toBe(3)
  })
})

describe('resumos do cartão', () => {
  it('config por kind', () => {
    expect(configSummary({ key: 'd', name: 'D', kind: 'draft', config: { target_words: 1200 } })).toBe('1.200 palavras')
    expect(configSummary({ key: 'd', name: 'D', kind: 'draft', config: {} })).toBe('Tamanho padrão')
    expect(configSummary({ key: 'i', name: 'I', kind: 'image', config: {} })).toBe('gpt-image-2.5-flare · 1536x1024')
    expect(configSummary({ key: 'i', name: 'I', kind: 'image', config: { model: 'gpt-image-2.5-flare', size: '1024x1024', style: 'aquarela' } })).toBe('gpt-image-2.5-flare · 1024x1024 · estilo: aquarela')
    expect(configSummary({ key: 'r', name: 'R', kind: 'review', config: { threshold: 75 } })).toBe('Nota mínima 75')
    expect(configSummary({ key: 'p', name: 'P', kind: 'publish', config: { status: 'review' } })).toBe('Envia para revisão')
    expect(configSummary({ key: 'a', name: 'A', kind: 'approval', config: { timeout_hours: 48, on_timeout: 'review' } })).toBe('Espera até 48 h e depois envia para revisão')
    expect(configSummary({ key: 'a', name: 'A', kind: 'approval', config: {} })).toBe('Espera sem prazo e depois envia para revisão')
    expect(configSummary({ key: 'a', name: 'A', kind: 'approval', config: { timeout_hours: 2, on_timeout: 'approve' } })).toBe('Espera até 2 h e depois segue como aprovado')
  })

  it('agente e rótulos do catálogo', () => {
    expect(agentSummary({ key: 'a', name: 'A', kind: 'draft', agent: { provider: 'anthropic', model: 'claude-opus' } })).toBe('Anthropic (Claude) · claude-opus')
    expect(agentSummary({ key: 'a', name: 'A', kind: 'draft' })).toBe('Sem agente')
    expect(agentSummary({ key: 'capa', name: 'Capa', kind: 'image' })).toBe('Usa a chave da OpenAI')
    expect(agentSummary({ key: 'publicar', name: 'Publicar', kind: 'publish' })).toBe('Automático')
    expect(agentSummary({ key: 'aprovacao', name: 'Aprovação', kind: 'approval' })).toBe('Decisão do admin')
    expect(kindLabel('approval')).toBe('Aprovação manual')
    expect(kindLabel('image', [kind({ kind: 'image', label: 'Capa do artigo' })])).toBe('Capa do artigo')
    expect(kindLabel('image')).toBe('Capa')
  })
})

describe('montagem do payload', () => {
  it('etapa criada a partir do catálogo usa os defaults da config', () => {
    const kinds = [kind({ kind: 'image', label: 'Capa', config_fields: [{ name: 'model', type: 'str', label: 'Modelo', default: 'gpt-image-2.5-flare' }] })]
    const created = createStepForm('image', kinds, ['capa'])
    expect(created).toMatchObject({ key: 'capa_2', kind: 'image', agent_id: null, config: { model: 'gpt-image-2.5-flare' } })
  })

  it('aprovação manual nasce sem agente e com prazo nulo e revisão no timeout', () => {
    const created = createStepForm('approval', [], ['aprovacao'])
    expect(created).toMatchObject({ kind: 'approval', agent_id: null, config: { timeout_hours: null, on_timeout: 'review' } })
    const payload = buildWorkflowPayload(form({ steps: [step({ kind: 'approval', agent_id: 2, config: { timeout_hours: null, on_timeout: 'review' } })] }))
    expect(payload.steps[0]).toMatchObject({ kind: 'approval', agent_id: null, config: { on_timeout: 'review' } })
  })

  it('trim, chaves extras de UI fora e config limpa', () => {
    const f = form({
      name: '  Meu fluxo  ',
      steps: [
        step({ key: ' pesquisa ', name: ' Pesquisa ', instructions: '  busque  ', keyTouched: true }),
        step({ key: 'rascunho', name: 'Rascunho', kind: 'draft', agent_id: 2, config: { target_words: 900, vazio: undefined }, transitions: [{ when: { var: 'score', op: '>=', value: 80 }, goto: 'end' }] }),
      ],
    })
    const payload = buildWorkflowPayload(f)
    expect(payload.name).toBe('Meu fluxo')
    expect(payload.steps[0]).toEqual({ key: 'pesquisa', name: 'Pesquisa', kind: 'research', agent_id: 1, instructions: 'busque', config: {}, transitions: [] })
    expect(payload.steps[1]!.config).toEqual({ target_words: 900 })
    expect(payload.steps[1]!.transitions).toEqual([{ when: { var: 'score', op: '>=', value: 80 }, goto: 'end' }])
    expect('keyTouched' in payload.steps[0]!).toBe(false)
  })

  it('workflowToForm + payload preservam o fluxo (sem ids)', () => {
    const detail: WorkflowDetail = {
      id: 3,
      name: 'Fluxo',
      description: 'd',
      is_active: true,
      mode: 'new',
      topics: ['tema'],
      category: { id: 2, name: 'Vendas', slug: 'vendas' },
      default_tags: ['tag'],
      cron_expression: '0 9 * * 1',
      next_run_at: null,
      created_by: null,
      created_at: '2026-12-01T12:00:00Z',
      updated_at: '2026-12-01T12:00:00Z',
      last_run: null,
      problems: [],
      steps: [
        {
          id: 9,
          position: 0,
          key: 'rascunho',
          name: 'Rascunho',
          kind: 'draft',
          agent_id: 1,
          agent: { id: 1, name: 'Redator', provider: 'anthropic', model: 'claude-opus' },
          instructions: 'escreva',
          config: { target_words: 800 },
          transitions: [{ when: null, goto: 'end' }],
        },
      ],
    }
    const f = workflowToForm(detail)
    expect(f.category_id).toBe(2)
    expect(buildWorkflowPayload(f)).toEqual({
      name: 'Fluxo',
      description: 'd',
      is_active: true,
      mode: 'new',
      topics: ['tema'],
      category_id: 2,
      persona_mode: 'none',
      persona_id: null,
      persona_category_id: null,
      default_tags: ['tag'],
      cron_expression: '0 9 * * 1',
      steps: [{ key: 'rascunho', name: 'Rascunho', kind: 'draft', agent_id: 1, instructions: 'escreva', config: { target_words: 800 }, transitions: [{ when: null, goto: 'end' }] }],
    })
  })

  it('template com agente nulo vira formulário editável', () => {
    const template: WorkflowTemplate = {
      key: 'completo',
      name: 'Fluxo completo',
      description: 'x',
      workflow: {
        name: 'Completo',
        description: '',
        topics: [],
        default_tags: [],
        cron_expression: '',
        steps: [
          { key: 'pesquisa', name: 'Pesquisa', kind: 'research', agent_id: null, instructions: '', config: {}, transitions: [{ when: null, goto: 'end' }] },
        ],
      },
    }
    const f = templateToForm(template)
    expect(f.name).toBe('Completo')
    expect(f.steps[0]!.agent_id).toBeNull()
    expect(f.steps[0]!.transitions).toEqual([{ when: null, goto: 'end' }])
  })

  it('cloneStepForm não compartilha config nem transições', () => {
    const original = step({ config: { a: 1 }, transitions: [{ when: { var: 'score', op: '>=', value: 1 }, goto: 'end' }] })
    const copy = cloneStepForm(original)
    copy.config.a = 2
    copy.transitions[0]!.goto = 'pesquisa'
    expect(original.config.a).toBe(1)
    expect(original.transitions[0]!.goto).toBe('end')
  })
})

describe('validação local', () => {
  it('nome, etapas e chaves', () => {
    expect(validateWorkflowForm(form({ name: '', steps: [] }))).toMatchObject({
      form: { name: 'Informe o nome do fluxo.', steps: 'Adicione pelo menos uma etapa.' },
    })
    const dup = validateWorkflowForm(form({ steps: [step(), step({ name: 'Outra' })] }))
    expect(dup.steps[1]!.key).toContain('Já existe')
    const bad = validateWorkflowForm(form({ steps: [step({ key: 'Mau' })] }))
    expect(bad.steps[0]!.key).toContain('minúsculas')
  })

  it('agente obrigatório por kind, configs e transições', () => {
    const kinds = [
      kind({ kind: 'draft', needs_agent: true }),
      kind({ kind: 'review', config_fields: [{ name: 'threshold', type: 'int', label: 'Nota', default: 80, min: 0, max: 100 }] }),
    ]
    const errors = validateWorkflowForm(form({
      steps: [
        step({ key: 'rascunho', kind: 'draft', agent_id: null }),
        step({
          key: 'revisao',
          kind: 'review',
          config: { threshold: 200, max_visits: 11 },
          transitions: [
            { when: { var: 'score', op: '>=', value: 80 }, goto: 'nao_existe' },
            { when: { var: 'approved', op: '==', value: 1 }, goto: 'end' },
          ],
        }),
      ],
    }), kinds)
    expect(errors.steps[0]!.agent_id).toContain('agente')
    expect(errors.steps[1]!['config.threshold']).toContain('Máximo')
    expect(errors.steps[1]!['config.max_visits']).toContain('1 e 10')
    expect(errors.steps[1]!['transitions.0']).toContain('não existe')
    expect(errors.steps[1]!['transitions.1']).toContain('sim ou não')
  })

  it('agendamento exige temas', () => {
    const errors = validateWorkflowForm(form({ cron_expression: '0 9 * * 1', topics: [] }))
    expect(errors.form.topics).toContain('tema')
  })

  it('valida prazo (1–720) e Ao expirar da aprovação manual', () => {
    const errors = validateWorkflowForm(form({
      steps: [
        step({ key: 'aprovacao', kind: 'approval', agent_id: null, config: { timeout_hours: 800, on_timeout: 'talvez' } }),
        step({ key: 'aprovacao_ok', kind: 'approval', agent_id: null, config: { timeout_hours: null, on_timeout: 'approve' } }),
      ],
    }))
    expect(errors.steps[0]!['config.timeout_hours']).toContain('Máximo')
    expect(errors.steps[0]!['config.on_timeout']).toBe('Opção inválida.')
    expect(errors.steps[1]).toBeUndefined()
  })
})

describe('erros do backend', () => {
  it('separa steps.N.campo do restante', () => {
    const mapped = mapWorkflowFieldErrors({
      'steps.0.key': 'Chave duplicada.',
      'steps.2.agent_id': 'Escolha um agente.',
      name: 'Já existe um fluxo com este nome.',
    })
    expect(mapped.form).toEqual({ name: 'Já existe um fluxo com este nome.' })
    expect(mapped.steps).toEqual({ 0: { key: 'Chave duplicada.' }, 2: { agent_id: 'Escolha um agente.' } })
  })

  it('agrupa problems por etapa', () => {
    expect(problemsByStep([{ step_key: 'a', message: 'Agente excluído.' }, { step_key: null, message: 'Geral.' }])).toEqual({ a: 'Agente excluído.' })
  })
})

describe('execuções', () => {
  const run = (over: Partial<WorkflowStepRun> = {}): WorkflowStepRun => ({
    id: 1,
    step_key: 'revisao',
    step_name: 'Revisão',
    kind: 'review',
    iteration: 1,
    status: 'succeeded',
    summary: '',
    output: null,
    error: null,
    input_tokens: 0,
    output_tokens: 0,
    model_used: null,
    started_at: null,
    finished_at: null,
    ...over,
  })

  it('agrupa por etapa e ordena as voltas', () => {
    const grouped = groupStepRuns([run({ id: 2, iteration: 2 }), run({ id: 1, iteration: 1 }), run({ id: 3, step_key: 'publicar', kind: 'publish' })])
    expect(grouped.revisao!.map((r) => r.iteration)).toEqual([1, 2])
    expect(grouped.publicar).toHaveLength(1)
  })

  it('status exibido no diagrama', () => {
    expect(diagramStepStatus('a', [run({ step_key: 'a', status: 'failed' })], { runStatus: 'running', currentStep: 'a' })).toBe('failed')
    expect(diagramStepStatus('a', undefined, { runStatus: 'running', currentStep: 'a' })).toBe('running')
    expect(diagramStepStatus('b', undefined, { runStatus: 'running', currentStep: 'a' })).toBe('pending')
    expect(diagramStepStatus('b', undefined, { runStatus: 'pending', currentStep: null })).toBe('pending')
    expect(diagramStepStatus('b', undefined, { runStatus: 'succeeded', currentStep: null })).toBe('skipped')
  })

  it('backoff do polling dobra até 30 s', () => {
    expect(pollDelay(0)).toBe(3000)
    expect(pollDelay(1)).toBe(6000)
    expect(pollDelay(2)).toBe(12_000)
    expect(pollDelay(3)).toBe(24_000)
    expect(pollDelay(4)).toBe(30_000)
    expect(pollDelay(50)).toBe(30_000)
    expect(pollDelay(-1)).toBe(3000)
  })

  it('abre na etapa que falhou; senão na que está rodando; senão nenhuma', () => {
    const ok = run({ step_key: 'pesquisa', status: 'succeeded' })
    const failed = run({ step_key: 'revisao', status: 'failed' })
    const running = run({ step_key: 'rascunho', status: 'running' })
    expect(defaultRunStepKey({ status: 'failed', current_step: null, steps: [ok, running, failed] })).toBe('revisao')
    expect(defaultRunStepKey({ status: 'running', current_step: 'rascunho', steps: [ok, running] })).toBe('rascunho')
    expect(defaultRunStepKey({ status: 'running', current_step: 'capa', steps: [ok] })).toBe('capa')
    expect(defaultRunStepKey({ status: 'waiting', current_step: 'aprovacao', steps: [ok, run({ step_key: 'aprovacao', kind: 'approval', status: 'waiting' })] })).toBe('aprovacao')
    expect(defaultRunStepKey({ status: 'succeeded', current_step: null, steps: [ok] })).toBeNull()
  })

  it('status waiting no diagrama', () => {
    expect(diagramStepStatus('a', [run({ step_key: 'a', kind: 'approval', status: 'waiting' })], { runStatus: 'waiting', currentStep: 'a' })).toBe('waiting')
    expect(diagramStepStatus('a', undefined, { runStatus: 'waiting', currentStep: 'a' })).toBe('waiting')
  })
})

describe('erros de execução em português', () => {
  it('extrai o provedor e infere o código do texto cru', () => {
    expect(providerFromError("no API key configured for provider 'openai'")).toBe('openai')
    expect(providerFromError('sem provedor')).toBeNull()
    expect(inferWorkflowErrorCode("no API key configured for provider 'openai'")).toBe('credential_missing')
    expect(inferWorkflowErrorCode('no_article_yet')).toBe('no_article_yet')
    expect(inferWorkflowErrorCode('worker stopped unexpectedly')).toBe('worker_stopped')
    expect(inferWorkflowErrorCode('step failed')).toBe('step_failed')
    expect(inferWorkflowErrorCode('outra coisa')).toBeNull()
  })

  it('credential_missing indica a chave e o link para Chaves de API', () => {
    const info = describeWorkflowError("no API key configured for provider 'openai'", 'credential_missing', { kind: 'image' })
    expect(info?.message).toBe('Cadastre a chave da OpenAI em Chaves de API para gerar capas.')
    expect(info?.link).toEqual({ href: '/admin/chaves', label: 'Abrir Chaves de API' })
    expect(describeWorkflowError("sem chave", 'credential_missing')?.message).toBe('Cadastre a chave de API do provedor em Chaves de API para continuar a execução.')
  })

  it('no_credit pede recarga e cita o provedor', () => {
    const error = 'Sem crédito na API da Anthropic: Your credit balance is too low'
    expect(inferWorkflowErrorCode(error)).toBe('no_credit')
    expect(describeWorkflowError(error)?.message).toContain('crédito na API da Anthropic')
    expect(describeWorkflowError('', 'no_credit')?.message).toContain('Recarregue o saldo')
  })

  it('no_article_yet, step_failed e worker_stopped têm mensagens próprias', () => {
    expect(describeWorkflowError('no_article_yet', 'no_article_yet')?.message).toContain('Ainda não há artigo')
    expect(describeWorkflowError('step_failed', 'step_failed')?.message).toContain('Uma etapa falhou')
    expect(describeWorkflowError('worker_stopped', 'worker_stopped')?.message).toContain('interrompida pelo worker')
  })

  it('código desconhecido mantém o texto cru; sem erro não há mensagem', () => {
    expect(describeWorkflowError('Falha na revisão', 'review_failed')?.message).toBe('Falha na revisão')
    expect(describeWorkflowError(null, null)).toBeNull()
    expect(describeWorkflowError('  ', null)).toBeNull()
  })
})

describe('highlightFromPath', () => {
  it('agrupa visitas por etapa e deduplica as arestas', async () => {
    const { highlightFromPath } = await import('../../app/utils/workflows')
    const item = (step_key: string, visit: number, next: string) => ({
      index: 0, step_key, step_name: step_key, kind: 'draft' as const, visit, vars: { iteration: visit }, decision: null, next, reason: '',
    })
    const h = highlightFromPath([item('a', 1, 'b'), item('b', 1, 'a'), item('a', 2, 'b'), item('b', 2, 'end')])
    expect(h.visits).toEqual({ a: [1, 2], b: [1, 2] })
    expect(h.edges.sort()).toEqual(['a→b', 'b→a', 'b→end'])
  })
})

describe('custos dos fluxos', () => {
  it('formata dólar em pt-BR', () => {
    expect(formatUsd('0.42')).toBe('US$ 0,42')
    expect(formatUsd(1234.5)).toBe('US$ 1.234,50')
    expect(formatUsd('0.0042')).toBe('US$ 0,0042')
    expect(formatUsd('0')).toBe('US$ 0,00')
    expect(formatUsd(null)).toBe('-')
    expect(formatUsd('abc')).toBe('-')
  })
  it('formata faixa', () => {
    expect(formatUsdRange('0.42', '0.71')).toBe('US$ 0,42 – 0,71')
    expect(formatUsdRange('0.42', '0.42')).toBe('US$ 0,42')
    expect(formatUsdRange(null, '0.71')).toBe('US$ 0,71')
  })
  it('rotula modelo, preço e esforço', () => {
    expect(modelLabel('claude-sonnet-5-5')).toBe('Claude Sonnet 5.5')
    expect(modelLabel('gpt-5.4')).toBe('gpt-5.4')
    expect(modelPriceLabel('claude-opus-5-5')).toBe('US$ 4 / US$ 20 por 1M')
    expect(modelPriceLabel('modelo-x')).toBe('')
    expect(effortLabel('xhigh')).toBe('Muito alto')
  })
  it('rotula custo da etapa e da execução', () => {
    expect(stepCostLabel({ usd: '0.12' })).toBe('≈ US$ 0,12')
    expect(stepCostLabel({ usd: null })).toBe('sem preço')
    expect(runCostLabel('0.58')).toBe('US$ 0,58')
    expect(runCostLabel('0.58', true)).toBe('US$ 0,58 (parcial)')
    expect(runCostLabel(null, true)).toBe('-')
  })
  it('indexa estimativas por chave', () => {
    expect(estimateByKey(null)).toEqual({})
  })
})
