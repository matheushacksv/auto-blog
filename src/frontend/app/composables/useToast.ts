export type ToastKind = 'success' | 'error' | 'info'

export interface Toast {
  id: number
  kind: ToastKind
  message: string
}

let seq = 0

/**
 * Avisos efêmeros do admin (renderizados por `<AdminToasts />` no layout).
 *
 * @example
 * const toast = useToast()
 * toast.success('Artigo salvo')
 * toast.error('Não foi possível salvar')   // erros ficam mais tempo na tela
 * toast.push({ kind: 'info', message: 'Rodando…', timeout: 0 })  // 0 = não some sozinho
 */
export function useToast() {
  const toasts = useState<Toast[]>('adminToasts', () => [])

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  function push(t: { kind?: ToastKind; message: string; timeout?: number }): number {
    const kind = t.kind ?? 'info'
    const id = ++seq
    toasts.value = [...toasts.value, { id, kind, message: t.message }]
    // Timer só no navegador (o admin é SPA, mas o composable não deve vazar no SSR).
    const timeout = t.timeout ?? (kind === 'error' ? 8000 : 4000)
    if (import.meta.client && timeout > 0) setTimeout(() => dismiss(id), timeout)
    return id
  }

  return {
    toasts,
    push,
    dismiss,
    success: (message: string) => push({ kind: 'success', message }),
    error: (message: string) => push({ kind: 'error', message }),
    info: (message: string) => push({ kind: 'info', message }),
  }
}
