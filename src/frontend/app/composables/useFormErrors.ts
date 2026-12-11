import { AdminApiError } from '~/composables/useAdminApi'

/**
 * Erros de formulário vindos do backend. As mensagens já chegam em pt-BR e os campos já vêm
 * mapeados (por `field` ou pelo `loc` do 422): aqui só se decide onde mostrar. Pinta cada campo
 * conhecido (`known`); o que não casa com campo (regra do modelo inteiro, 5xx) vira toast, para
 * nada se perder.
 */
export function useFormErrors(known: string[]) {
  const errors = ref<Record<string, string>>({})
  const toast = useToast()

  function clear(key?: string) {
    if (key) delete errors.value[key]
    else errors.value = {}
  }

  /** Devolve true se algum campo foi pintado. */
  function apply(e: unknown): boolean {
    const next: Record<string, string> = {}
    let general = ''
    if (e instanceof AdminApiError) {
      for (const [k, v] of Object.entries(e.fields)) {
        if (known.includes(k)) next[k] = v
        else general ||= v
      }
      if (!Object.keys(next).length) general ||= e.message
    } else {
      general = 'Algo deu errado. Tente novamente.'
    }
    errors.value = next
    if (!Object.keys(next).length || general) toast.error(general || 'Confira os campos destacados.')
    return Object.keys(next).length > 0
  }

  return { errors, clear, apply }
}
