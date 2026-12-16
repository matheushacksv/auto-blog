import type { CompetitorMention } from '~~/shared/types/workflows'
import type { SourceRule, SourceRuleInput } from '~~/shared/types/sources'

export interface SourceFormState {
  name: string
  domains: string[]
  aliases: string[]
  is_active: boolean
}

export const SOURCE_NAME_MAX = 100

export function emptySourceForm(): SourceFormState {
  return { name: '', domains: [], aliases: [], is_active: true }
}

export function sourceToForm(r: SourceRule): SourceFormState {
  return { name: r.name, domains: [...r.domains], aliases: [...r.aliases], is_active: r.is_active }
}

/** Validação local (o backend valida de novo). Devolve erros por campo. */
export function validateSource(f: SourceFormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!f.name.trim()) errors.name = 'Informe o nome.'
  else if (f.name.trim().length > SOURCE_NAME_MAX) errors.name = `Use no máximo ${SOURCE_NAME_MAX} caracteres.`
  if (!f.domains.length) errors.domains = 'Informe ao menos um domínio.'
  return errors
}

export function buildSourcePayload(f: SourceFormState): SourceRuleInput {
  return { name: f.name.trim(), domains: f.domains, aliases: f.aliases, is_active: f.is_active }
}

/** PATCH só com o que mudou. */
export function diffSourcePayload(f: SourceFormState, base: SourceFormState): Partial<SourceRuleInput> {
  const out: Partial<SourceRuleInput> = {}
  if (f.name.trim() !== base.name) out.name = f.name.trim()
  if (JSON.stringify(f.domains) !== JSON.stringify(base.domains)) out.domains = f.domains
  if (JSON.stringify(f.aliases) !== JSON.stringify(base.aliases)) out.aliases = f.aliases
  if (f.is_active !== base.is_active) out.is_active = f.is_active
  return out
}

/** "Growth Machine (2×), MKT4EDU (6×)" */
export function formatCompetitors(list: CompetitorMention[]): string {
  return list.map((c) => `${c.name} (${c.count}×)`).join(', ')
}
