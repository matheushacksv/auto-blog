/** `SourceRuleOut` de `/api/sources`: concorrente bloqueado (nunca citado nem linkado). */
export interface SourceRule {
  id: number
  name: string
  domains: string[]
  aliases: string[]
  is_active: boolean
  created_at: string
  updated_at: string
}

/** Corpo de `POST /sources` (e, parcial, de `PATCH /sources/{id}`). */
export interface SourceRuleInput {
  name: string
  domains: string[]
  aliases: string[]
  is_active: boolean
}
