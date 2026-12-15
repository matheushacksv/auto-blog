// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  modules: ['@nuxt/fonts', '@nuxt/image'],

  css: ['~/assets/css/tokens.css', '~/assets/css/base.css', '~/assets/css/sections.css'],

  runtimeConfig: {
    // Só no servidor: para onde server/api/[...path].ts encaminha /api/**.
    // Em dev é o Django local; no compose vira http://api:8000 via
    // NUXT_API_BASE. O navegador nunca fala direto com o Django: mesma
    // origem, sem CORS.
    apiBase: 'http://localhost:8000',
    public: {
      // Site institucional, destino dos CTAs de análise.
      siteUrl: 'https://grupoenriquecedor.com.br',
      // Base canônica do blog (NUXT_PUBLIC_BLOG_URL), sem barra final. Alimenta
      // canonical, og:*, JSON-LD, sitemap e feeds; não deriva do request.
      blogUrl: 'http://localhost:3000',
    },
  },

  // Pré-comprime os assets estáticos (gzip e brotli): o servidor Node do Nitro entrega a versão
  // comprimida quando o navegador aceita. Sem isso o mermaid (≈3 MB de JS) ia cru e demorava a desenhar.
  nitro: { compressPublicAssets: { gzip: true, brotli: true } },

  // Self-hospeda as fontes no build (com preload e fallback ajustado).
  // Português cabe inteiro em `latin`.
  fonts: {
    defaults: { subsets: ['latin'] },
    families: [
      { name: 'Poppins', weights: [400, 500, 600, 700], preload: true },
    ],
  },

  // Cache de borda para Core Web Vitals: HTML servido do cache e revalidado em
  // segundo plano. Erros (404/5xx) não entram no cache do Nitro, então a
  // página inexistente continua respondendo 404. Feeds/sitemap/llms têm cache
  // próprio (defineCachedEventHandler) nos handlers.
  // 60s: artigo publicado ou editado aparece na home em até ~1 min (com 300s levava até 5+ min).
  routeRules: {
    '/': { swr: 60 },
    '/artigos/**': { swr: 60 },
    '/autores/**': { swr: 60 },
    '/clientes/**': { swr: 300 },
    // Admin: SPA (sem SSR), nunca cacheado nem indexado. Nenhuma regra swr
    // acima casa com /admin. O BFF (/admin-api) também é no-store; ver
    // server/utils/admin-security.ts para o desenho de segurança.
    '/admin/**': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' } },
    '/admin-api/**': { headers: { 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' } },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'pt-BR' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#050505' },
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'alternate', type: 'application/rss+xml', href: '/feed.xml', title: 'Blog Grupo Enriquecedor' },
      ],
    },
  },
})
