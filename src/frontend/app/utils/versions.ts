import type { VersionSource } from '~~/shared/types/versions'

export const SOURCE_LABEL: Record<VersionSource, string> = {
  human: 'Humano',
  ai_job: 'Agente',
  workflow: 'Fluxo',
  refresh: 'Atualização',
  approval: 'Aprovação',
  restore: 'Restauração',
}

export const FIELD_LABEL: Record<string, string> = {
  title: 'Título',
  excerpt: 'Resumo',
  meta_description: 'Descrição para o Google',
  tags: 'Tags',
}

/** Valor de campo do diff para exibição (tags viram lista separada por vírgula). */
export function fieldText(v: string | string[] | null): string {
  if (Array.isArray(v)) return v.join(', ')
  return v ?? ''
}
