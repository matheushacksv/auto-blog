import type { MaybeRefOrGetter } from 'vue'

export const DEFAULT_OG_IMAGE = '/og-default.jpg'
const SITE_NAME = 'Blog Grupo Enriquecedor'

/**
 * og:image/twitter:image com fallback na imagem da marca. Largura, altura e
 * alt só acompanham o fallback (1200×630 conhecidos): numa capa qualquer não
 * sabemos as dimensões, e declarar errado é pior do que omitir.
 */
export function useSocialImage(cover?: MaybeRefOrGetter<string | null | undefined>) {
  const absoluteUrl = useAbsoluteUrl()
  const image = computed(() => toValue(cover) || absoluteUrl(DEFAULT_OG_IMAGE))
  const isDefault = computed(() => !toValue(cover))
  useSeoMeta({
    ogImage: image,
    twitterImage: image,
    ogImageWidth: () => (isDefault.value ? 1200 : undefined),
    ogImageHeight: () => (isDefault.value ? 630 : undefined),
    ogImageAlt: () => (isDefault.value ? SITE_NAME : undefined),
    twitterCard: 'summary_large_image',
  })
  return image
}
