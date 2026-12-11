/**
 * Protege contra perder edição: ao sair da rota (menu, voltar) abre um diálogo; ao fechar/recarregar
 * a aba, o aviso nativo do navegador. `allowLeave()` desarma o guarda (depois de salvar/excluir).
 * Quem usa renderiza `<AdminConfirmDialog v-model:open="askLeave" @confirm="leave" @cancel="stay">`.
 */
export function useUnsavedGuard(dirty: Ref<boolean>) {
  const askLeave = ref(false)
  let resolver: ((ok: boolean) => void) | null = null
  let allowed = false

  onBeforeRouteLeave(() => {
    if (allowed || !dirty.value) return true
    askLeave.value = true
    return new Promise<boolean>((resolve) => (resolver = resolve))
  })

  function answer(ok: boolean) {
    askLeave.value = false
    resolver?.(ok)
    resolver = null
  }

  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!dirty.value || allowed) return
    e.preventDefault()
    e.returnValue = '' // exigido por alguns navegadores para exibir o aviso
  }
  onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

  return { askLeave, stay: () => answer(false), leave: () => answer(true), allowLeave: () => (allowed = true) }
}
