/** Links para o site institucional; a base vem de runtimeConfig.public.siteUrl. */
export function useSiteLinks() {
  const { siteUrl } = useRuntimeConfig().public
  const base = String(siteUrl).replace(/\/+$/, '')
  return {
    site: `${base}/`,
    analise: `${base}/#formulario`,
    instagram: 'https://www.instagram.com/ohenriquecedor/',
  }
}
