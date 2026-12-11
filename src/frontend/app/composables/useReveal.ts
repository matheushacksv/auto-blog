/**
 * Um único IntersectionObserver para a página inteira, em vez de um por
 * seção. Cada elemento é observado uma vez e liberado assim que entra:
 * animação de entrada não precisa acontecer duas vezes.
 *
 * O design-system fazia isto com `.reveal` + classe `.active`; a diferença
 * aqui é o unobserve e o respeito a prefers-reduced-motion.
 */
export function useReveal() {
  onMounted(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          e.target.classList.add('is-in')
          io.unobserve(e.target)
        }
      },
      // -12% embaixo: dispara quando o bloco já entrou de verdade, não na
      // primeira fatia de pixel.
      { rootMargin: '0px 0px -12% 0px' },
    )

    for (const el of document.querySelectorAll('.reveal, .stagger')) io.observe(el)
    onBeforeUnmount(() => io.disconnect())
  })
}
