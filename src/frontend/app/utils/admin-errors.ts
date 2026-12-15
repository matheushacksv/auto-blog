// Interpretação dos erros do Django Ninja / BFF para mensagens em pt-BR.

export interface ParsedApiError {
  status: number
  /** Mensagem geral, pronta para toast ou banner. */
  message: string
  /** Erros por campo, ex.: `{ title: 'Campo obrigatório' }`. Chave = `field` do backend ou último nome string do `loc`. */
  fields: Record<string, string>
  /** Código estável do erro (`slug_conflict`...), quando o backend enviou um conhecido. */
  code?: string
  /** Campo apontado pelo backend (`field`), quando há. */
  field?: string
}

interface NinjaIssue {
  type?: string
  loc?: (string | number)[]
  msg?: string
  ctx?: { min_length?: number; max_length?: number }
}

/** Código estável do backend (README: "Erros da API e códigos estáveis") -> mensagem em pt-BR. */
export const ERROR_CODE_MESSAGES: Record<string, string> = {
  staff_required: 'Esta área é restrita à equipe.',
  superuser_required: 'Apenas superusuários podem gerenciar administradores.',
  administrator_not_found: 'Administrador não encontrado.',
  administrator_self_deactivate: 'Você não pode desativar a própria conta.',
  administrator_self_demote: 'Você não pode remover o próprio acesso de superusuário.',
  invalid_reset_link: 'Link inválido ou expirado. Solicite outro link.',
  password_same: 'Escolha uma senha diferente da atual.',
  administrator_inactive: 'Reative a conta antes de conceder o acesso de superusuário.',
  slug_conflict: 'Este endereço (slug) já está em uso.',
  name_conflict: 'Já existe um registro com este nome.',
  email_conflict: 'Este e-mail já está cadastrado.',
  password_invalid: 'Senha não aceita. Escolha uma senha mais forte.',
  category_not_found: 'A categoria escolhida não existe mais.',
  article_not_found: 'Artigo não encontrado. Pode ter sido excluído.',
  testimonial_not_found: 'Case não encontrado. Pode ter sido excluído.',
  agent_not_found: 'Agente não encontrado. Pode ter sido excluído.',
  job_not_found: 'Execução não encontrada.',
  credential_not_found: 'Não há chave cadastrada para este provedor.',
  media_not_found: 'Imagem não encontrada. Pode ter sido excluída.',
  published_at_requires_published: 'A data de publicação só vale para itens publicados.',
  highlight_label_requires_highlight: 'O complemento só vale com um destaque (ex.: +38%).',
  credential_missing: 'Não há chave de API para o provedor deste agente. Cadastre em Chaves de API.',
  credential_unreadable: 'Não foi possível ler a chave salva. Salve a chave de novo.',
  agent_inactive: 'O agente está inativo. Ative-o para gerar um artigo.',
  agent_flow_only: 'Este agente trabalha apenas em fluxos.',
  publish_at_requires_publish_mode: 'Publicação agendada só vale para agentes que publicam direto.',
  topic_required: 'Informe um tema: este agente não tem temas cadastrados.',
  recurring_needs_topics: 'Agentes com agendamento precisam de pelo menos um tema.',
  invalid_model: 'O id do modelo não é válido para este provedor.',
  invalid_cron: 'Expressão cron inválida. Use 5 campos: minuto, hora, dia, mês e dia da semana.',
  cron_interval_too_short: 'O intervalo mínimo entre execuções é de 1 hora.',
  job_not_cancellable: 'Só execuções na fila podem ser canceladas.',
  job_not_retryable: 'Só execuções que falharam ou foram canceladas podem ser repetidas.',
  workflow_needs_steps: 'O fluxo precisa de pelo menos uma etapa (e no máximo 12).',
  step_key_invalid: 'Chave da etapa inválida: use letras minúsculas, números e _ (começando por letra, até 40).',
  step_key_duplicate: 'Já existe outra etapa com esta chave neste fluxo.',
  step_agent_required: 'Escolha o agente desta etapa.',
  step_agent_not_found: 'O agente desta etapa não existe mais. Escolha outro.',
  transition_target_invalid: 'Uma condição aponta para uma etapa que não existe no fluxo.',
  transition_condition_invalid: 'Condição inválida: confira a variável, o operador e o valor.',
  invalid_step_config: 'Configuração da etapa inválida. Confira os campos.',
  workflow_not_found: 'Fluxo não encontrado. Pode ter sido excluído.',
  workflow_run_not_found: 'Execução do fluxo não encontrada.',
  workflow_inactive: 'O fluxo está inativo. Ative-o para executar.',
  run_not_cancellable: 'Só execuções na fila podem ser canceladas.',
  run_not_retryable: 'Só execuções que falharam ou foram canceladas podem ser repetidas.',
  run_not_waiting: 'Esta execução não está mais aguardando aprovação.',
  comment_required: 'Escreva um comentário para pedir ajustes.',
  file_too_large: 'Arquivo grande demais.',
  invalid_image: 'O arquivo não é uma imagem válida (JPEG, PNG, WEBP ou GIF).',
  image_too_large: 'Imagem grande demais (máx. 24 megapixels). Reduza e envie de novo.',
  invalid_service_account: 'O JSON informado não é uma service account válida. Confira o arquivo e tente novamente.',
  invalid_property: 'Propriedade inválida. Use sc-domain:seu-dominio.com.br ou a URL completa do site.',
  search_console_forbidden: 'O Search Console recusou o acesso. Adicione o client_email como usuário da propriedade com permissão Restrita e tente novamente.',
  search_console_not_configured: 'O Search Console ainda não foi configurado. Informe a propriedade e a service account em Chaves.',
  run_not_pending_refresh: 'Esta execução não tem mais uma atualização pendente.',
  invalid_range: 'Intervalo inválido: o calendário aceita no máximo 62 dias.',
  version_not_found: 'Versão não encontrada. Pode ter sido removida pela retenção.',
  version_is_current: 'Esta versão já é igual ao artigo atual.',
  article_not_refreshable: 'Este artigo não pode ser atualizado porque não está publicado.',
}

/** Campo do formulário para os erros de schema, cujo `loc` aponta o corpo inteiro e não um campo. */
const SCHEMA_CODE_FIELDS: Record<string, string> = {
  invalid_cron: 'cron_expression',
  cron_interval_too_short: 'cron_expression',
  recurring_needs_topics: 'cron_expression',
  highlight_label_requires_highlight: 'highlight_label',
  invalid_model: 'model',
  invalid_service_account: 'service_account_json',
  invalid_property: 'property',
}

/**
 * Erros de schema sem código (`ValueError` nos validadores do backend): chegam como "Value error, <texto em inglês>".
 * São poucos e fixos; o que não está aqui passa como veio.
 */
const UNCODED_MESSAGES: [RegExp, string][] = [
  [/scheduled_for cannot be in the past/i, 'A data de execução não pode estar no passado.'],
  [/publish_at must be after/i, 'A data de publicação deve ser depois da execução.'],
  [/invalid slug/i, 'Endereço (slug) inválido.'],
  [/api_key has an invalid format/i, 'Formato de chave inválido.'],
  [/does not look like an? (\w+) API key/i, 'Esta chave não parece ser do provedor escolhido.'],
]

const STATUS_MESSAGES: Record<number, string> = {
  0: 'Sem conexão com o servidor. Verifique sua internet.',
  401: 'Sua sessão expirou. Entre novamente.',
  403: 'Você não tem permissão para esta ação.',
  404: 'Não encontrado.',
  409: 'Conflito: o registro foi alterado ou já existe.',
  413: 'Arquivo grande demais.',
  422: 'Confira os campos destacados.',
  429: 'Muitas tentativas. Aguarde um pouco.',
}

/** Mensagem genérica para um status HTTP (5xx incluso). */
export function statusMessage(status: number): string {
  return STATUS_MESSAGES[status] ?? (status >= 500 ? 'Erro no servidor. Tente novamente em instantes.' : 'Não foi possível concluir a ação.')
}

function issueMessage(i: NinjaIssue): string {
  if (i.type && ERROR_CODE_MESSAGES[i.type]) return ERROR_CODE_MESSAGES[i.type]!
  switch (i.type) {
    case 'missing': return 'Campo obrigatório.'
    case 'string_too_short': return i.ctx?.min_length ? `Mínimo de ${i.ctx.min_length} caracteres.` : 'Texto curto demais.'
    case 'string_too_long': return i.ctx?.max_length ? `Máximo de ${i.ctx.max_length} caracteres.` : 'Texto longo demais.'
    case 'string_type': case 'int_parsing': case 'int_type': case 'float_parsing': return 'Valor inválido.'
    case 'url_parsing': case 'url_scheme': return 'URL inválida.'
    case 'enum': case 'literal_error': return 'Opção inválida.'
  }
  const msg = (i.msg ?? '').replace(/^Value error,\s*/i, '').trim()
  if (/valid email/i.test(msg)) return 'E-mail inválido.'
  const known = UNCODED_MESSAGES.find(([re]) => re.test(msg))
  if (known) return known[1]
  return msg || 'Valor inválido.'
}

/**
 * Converte o corpo de erro (`{detail: string | [{loc,msg,type}]}`, ou o do
 * BFF, `{data:{detail}}`) em mensagem + erros por campo.
 * Erros 5xx nunca expõem o texto do servidor.
 */
export function parseApiError(status: number, body: unknown): ParsedApiError {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const nested = (b.data && typeof b.data === 'object' ? (b.data as Record<string, unknown>).detail : undefined) as unknown
  const detail = b.detail ?? nested
  const fields: Record<string, string> = {}
  const out: ParsedApiError = { status, message: '', fields }

  if (status >= 500) return { status, message: statusMessage(status), fields }

  if (Array.isArray(detail)) {
    const general: string[] = []
    for (const raw of detail as NinjaIssue[]) {
      const loc = raw.loc ?? []
      // Listas aninhadas (steps.N.campo) precisam do caminho inteiro para achar o cartão certo.
      const nested = loc[0] === 'body' || loc[0] === 'payload' ? loc.slice(1) : loc
      let name = [...loc].reverse().find((p): p is string => typeof p === 'string')
      if (nested.length >= 3 && typeof nested[0] === 'string' && typeof nested[1] === 'number') {
        name = nested.map(String).join('.')
      }
      const msg = issueMessage(raw)
      const coded = !!raw.type && raw.type in ERROR_CODE_MESSAGES
      // `body`/`payload` sozinhos (validação de modelo inteiro) não são campo: o código diz qual é.
      if (!name || ['body', 'payload', 'query', 'path'].includes(name)) name = coded ? SCHEMA_CODE_FIELDS[raw.type!] : undefined
      if (coded) out.code ??= raw.type
      if (name) {
        fields[name] ??= msg
        if (coded) out.field ??= name
      } else general.push(msg)
    }
    return { ...out, message: general[0] ?? (out.field ? fields[out.field]! : statusMessage(422)), fields }
  }
  if (typeof detail === 'string' && detail.trim()) {
    const rawCode = b.code ?? (b.data as Record<string, unknown> | undefined)?.code
    const rawField = b.field ?? (b.data as Record<string, unknown> | undefined)?.field
    const code = typeof rawCode === 'string' ? rawCode : undefined
    const field = typeof rawField === 'string' && rawField ? rawField : undefined
    // Código desconhecido ou ausente: usa o texto do servidor como estava (fallback).
    const message = (code && ERROR_CODE_MESSAGES[code]) || detail.trim()
    if (field) fields[field] = message
    return { ...out, message, fields, ...(code ? { code } : {}), ...(field ? { field } : {}) }
  }
  return { status, message: statusMessage(status), fields }
}
