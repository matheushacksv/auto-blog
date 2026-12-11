/**
 * True abaixo do breakpoint do layout (padrão 900px). O admin é SPA, mas o
 * valor inicial é lido no setup para o primeiro render já sair no modo certo.
 * Reage a resize (rotação de tela, janela redimensionada).
 */
export function useNarrowScreen(maxWidth = 900) {
  const narrow = ref(false)
  const update = () => {
    if (import.meta.client) narrow.value = window.innerWidth < maxWidth
  }
  update()
  onMounted(() => {
    update()
    window.addEventListener('resize', update)
  })
  onBeforeUnmount(() => {
    if (import.meta.client) window.removeEventListener('resize', update)
  })
  return narrow
}
