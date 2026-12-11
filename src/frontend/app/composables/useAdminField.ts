import type { ComputedRef, InjectionKey } from 'vue'

/** Contexto que `AdminField` fornece aos controles filhos para ligar label, erro e ajuda por ARIA. */
export interface AdminFieldContext {
  id: string
  describedBy: ComputedRef<string | undefined>
  invalid: ComputedRef<boolean>
  required: ComputedRef<boolean>
}

export const ADMIN_FIELD_KEY: InjectionKey<AdminFieldContext> = Symbol('adminField')

/**
 * Uso nos controles de formulário: devolve os atributos de acessibilidade do
 * `AdminField` pai (ou os props explícitos, se o controle estiver solto).
 * `id` explícito vence o do campo.
 */
export function useAdminField(props: { id?: string; invalid?: boolean }) {
  const ctx = inject(ADMIN_FIELD_KEY, null)
  const fallbackId = `c-${useId()}`
  const id = computed(() => props.id ?? ctx?.id ?? fallbackId)
  // Boolean ausente chega como false (não undefined): por isso `||`, não `??`.
  const invalid = computed(() => !!props.invalid || (ctx?.invalid.value ?? false))
  const aria = computed(() => ({
    id: id.value,
    'aria-invalid': invalid.value ? ('true' as const) : undefined,
    'aria-describedby': ctx?.describedBy.value,
    'aria-required': ctx?.required.value ? ('true' as const) : undefined,
  }))
  return { id, invalid, aria }
}
