import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import AppHeader from '~/components/AppHeader.vue'
import AppFooter from '~/components/AppFooter.vue'
import ArticleCard from '~/components/ArticleCard.vue'
import ArticleCompact from '~/components/ArticleCompact.vue'
import ArticleCover from '~/components/ArticleCover.vue'
import CategorySection from '~/components/CategorySection.vue'
import CtaCard from '~/components/CtaCard.vue'
import ArticleMeta from '~/components/ArticleMeta.vue'
import ArticlePagination from '~/components/ArticlePagination.vue'
import CtaBand from '~/components/CtaBand.vue'
import FeaturedArticle from '~/components/FeaturedArticle.vue'
import { articleFactory, categoryFactory } from '../fixtures'
import { COVER_MOTIFS, coverFor } from '~/utils/cover'

const ANALISE = 'https://grupoenriquecedor.com.br/#formulario'

describe('AppHeader', () => {
  it('mostra o logo, o rótulo do blog e o CTA para a análise', async () => {
    const w = await mountSuspended(AppHeader)
    expect(w.find('.brand img').attributes('alt')).toBe('Grupo Enriquecedor')
    expect(w.find('.brand-tag').text()).toBe('Blog')
    const cta = w.find('.nav-cta')
    expect(cta.text()).toContain('Solicitar análise')
    expect(cta.attributes('href')).toBe(ANALISE)
  })

  it('abre e fecha o menu mobile, inclusive com Esc', async () => {
    const w = await mountSuspended(AppHeader, { attachTo: document.body })
    const toggle = w.find('.mobile-toggle')
    expect(toggle.attributes('aria-expanded')).toBe('false')

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(toggle.attributes('aria-label')).toBe('Fechar menu')
    expect(w.find('#mobile-nav').classes()).toContain('open')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(toggle.attributes('aria-expanded')).toBe('false')
    w.unmount()
  })

  it('fecha o menu ao escolher um link', async () => {
    const w = await mountSuspended(AppHeader)
    await w.find('.mobile-toggle').trigger('click')
    await w.find('#mobile-nav a').trigger('click')
    expect(w.find('#mobile-nav').classes()).not.toContain('open')
  })
})

describe('AppFooter', () => {
  it('tem dados da empresa, ano corrente e links externos certos', async () => {
    const w = await mountSuspended(AppFooter)
    expect(w.text()).toContain(`© ${new Date().getFullYear()} Grupo Enriquecedor`)
    expect(w.text()).toContain('CNPJ 66.891.934/0001-79')
    const insta = w.find('.insta-btn')
    expect(insta.attributes('target')).toBe('_blank')
    expect(insta.attributes('rel')).toContain('noopener')
    const hrefs = w.findAll('.footer-links a').map((a) => a.attributes('href'))
    expect(hrefs).toContain(ANALISE)
    expect(hrefs).toContain('/artigos')
  })
})

describe('ArticleMeta', () => {
  it('mostra data e tempo de leitura', async () => {
    const w = await mountSuspended(ArticleMeta, { props: { publishedAt: '2026-12-11T15:00:00Z', readingTime: 7 } })
    expect(w.find('time').attributes('datetime')).toBe('2026-12-11T15:00:00Z')
    expect(w.text()).toContain('11 de dez. de 2026')
    expect(w.text()).toContain('7 min de leitura')
  })

  it('sem data, mostra só o tempo de leitura', async () => {
    const w = await mountSuspended(ArticleMeta, { props: { publishedAt: null, readingTime: 3 } })
    expect(w.find('time').exists()).toBe(false)
    expect(w.find('.dot').exists()).toBe(false)
    expect(w.text()).toBe('3 min de leitura')
  })
})

describe('ArticleCover', () => {
  it('com imagem, mostra a imagem com lazy load', async () => {
    const w = await mountSuspended(ArticleCover, { props: { slug: 'a', src: 'https://cdn.example.com/capa.webp' } })
    const img = w.find('img')
    expect(img.attributes('src')).toBe('https://cdn.example.com/capa.webp')
    expect(img.attributes('alt')).toBe('')
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.attributes('fetchpriority')).toBeUndefined()
    expect(w.find('svg.art').exists()).toBe(false)
  })

  it('eager: carrega já e com prioridade (destaque acima da dobra)', async () => {
    const w = await mountSuspended(ArticleCover, { props: { slug: 'a', src: 'https://cdn.example.com/x.webp', eager: true } })
    expect(w.find('img').attributes('loading')).toBe('eager')
    expect(w.find('img').attributes('fetchpriority')).toBe('high')
  })

  it('sem imagem, desenha a ilustração do slug', async () => {
    const w = await mountSuspended(ArticleCover, { props: { slug: 'follow-up' } })
    const art = w.find('svg.art')
    expect(art.exists()).toBe(true)
    expect(art.attributes('aria-hidden')).toBe('true')
    expect(art.attributes('data-motif')).toBe(coverFor('follow-up').motif)
    expect(art.find('rect').attributes('fill')).toBe(coverFor('follow-up').palette.bg)
  })

  it.each(COVER_MOTIFS)('desenha o motivo %s', async (motif) => {
    // Acha um slug que caia no motivo, para cobrir os quatro desenhos.
    const slug = Array.from({ length: 200 }, (_, i) => `s${i}`).find((s) => coverFor(s).motif === motif)!
    const w = await mountSuspended(ArticleCover, { props: { slug } })
    expect(w.find('svg.art').attributes('data-motif')).toBe(motif)
    expect(w.findAll('svg.art g *').length).toBeGreaterThan(3)
  })

  it('imagem quebrada cai na ilustração', async () => {
    const w = await mountSuspended(ArticleCover, { props: { slug: 'a', src: 'https://cdn.example.com/404.webp' } })
    await w.find('img').trigger('error')
    expect(w.find('img').exists()).toBe(false)
    expect(w.find('svg.art').exists()).toBe(true)

    // Trocar a URL tenta a imagem de novo.
    await w.setProps({ src: 'https://cdn.example.com/nova.webp' })
    expect(w.find('img').attributes('src')).toBe('https://cdn.example.com/nova.webp')
  })
})

describe('ArticleCard', () => {
  it('capa, categoria, título com link, resumo e meta', async () => {
    const article = articleFactory({ title: 'Follow-up que funciona', slug: 'follow-up', cover_image_url: 'https://cdn.example.com/c.webp' })
    const w = await mountSuspended(ArticleCard, { props: { article } })
    expect(w.find('.cover img').attributes('src')).toBe('https://cdn.example.com/c.webp')
    const link = w.find('h3 a')
    expect(link.text()).toBe('Follow-up que funciona')
    expect(link.attributes('href')).toBe('/artigos/follow-up')
    expect(w.find('.label').text()).toBe('Processo comercial')
    expect(w.find('.excerpt').text()).toBe(article.excerpt)
    expect(w.text()).toContain('4 min de leitura')
  })

  it('sem capa, usa a ilustração', async () => {
    const w = await mountSuspended(ArticleCard, { props: { article: articleFactory() } })
    expect(w.find('.cover svg.art').exists()).toBe(true)
  })

  it('sem categoria ou com hideCategory, não mostra rótulo', async () => {
    const sem = await mountSuspended(ArticleCard, { props: { article: articleFactory({ category: null }) } })
    expect(sem.find('.label').exists()).toBe(false)
    const oculto = await mountSuspended(ArticleCard, { props: { article: articleFactory(), hideCategory: true } })
    expect(oculto.find('.label').exists()).toBe(false)
  })

  it('aceita h2 quando é o título principal da lista', async () => {
    const w = await mountSuspended(ArticleCard, { props: { article: articleFactory(), headingLevel: 'h2' } })
    expect(w.find('h2.title a').exists()).toBe(true)
    expect(w.find('h3').exists()).toBe(false)
  })
})

describe('ArticleCompact', () => {
  it('miniatura, título com link e data', async () => {
    const w = await mountSuspended(ArticleCompact, { props: { article: articleFactory({ slug: 'curto', title: 'Curto' }) } })
    expect(w.find('.thumb').exists()).toBe(true)
    expect(w.find('h3 a').attributes('href')).toBe('/artigos/curto')
    expect(w.find('time').text()).toBe('11 de dez. de 2026')
  })

  it('sem data, sem <time>', async () => {
    const w = await mountSuspended(ArticleCompact, { props: { article: articleFactory({ published_at: null }) } })
    expect(w.find('time').exists()).toBe(false)
  })
})

describe('FeaturedArticle', () => {
  it('capa com prioridade, categoria como rótulo e link', async () => {
    const w = await mountSuspended(FeaturedArticle, {
      props: { article: articleFactory({ slug: 'destaque', cover_image_url: 'https://cdn.example.com/d.webp' }) },
    })
    expect(w.find('.cover img').attributes('fetchpriority')).toBe('high')
    expect(w.find('.label').text()).toBe('Processo comercial')
    expect(w.find('h2 a').attributes('href')).toBe('/artigos/destaque')
  })

  it('sem categoria, rótulo "Mais recente"', async () => {
    const w = await mountSuspended(FeaturedArticle, { props: { article: articleFactory({ category: null }) } })
    expect(w.find('.label').text()).toBe('Mais recente')
  })
})

describe('CategorySection', () => {
  const category = categoryFactory({ name: 'Gestão de equipe', slug: 'gestao-de-equipe' })

  it('título, "Ver tudo" para a listagem, cards e lista compacta', async () => {
    const section = { category, highlights: [articleFactory(), articleFactory()], more: [articleFactory()], count: 3 }
    const w = await mountSuspended(CategorySection, { props: { section } })
    expect(w.find('h2').text()).toBe('Gestão de equipe')
    const verTudo = w.find('.head a')
    expect(verTudo.attributes('href')).toBe('/artigos?categoria=gestao-de-equipe')
    expect(verTudo.text()).toContain('sobre Gestão de equipe')
    expect(w.findAllComponents(ArticleCard)).toHaveLength(2)
    expect(w.findAllComponents(ArticleCompact)).toHaveLength(1)
    // O nome da categoria já é o título da seção.
    expect(w.findAll('.article-card .label')).toHaveLength(0)
  })

  it('sem lista compacta, não renderiza a coluna', async () => {
    const section = { category, highlights: [articleFactory()], more: [], count: 1 }
    const w = await mountSuspended(CategorySection, { props: { section } })
    expect(w.find('.list').exists()).toBe(false)
    expect(w.find('.grid').classes()).toContain('no-list')
  })
})

describe('ArticlePagination', () => {
  it('some quando há uma página só', async () => {
    const w = await mountSuspended(ArticlePagination, { props: { page: 1, total: 1 } })
    expect(w.find('nav').exists()).toBe(false)
  })

  it('primeira página: só "Mais antigos"', async () => {
    const w = await mountSuspended(ArticlePagination, { props: { page: 1, total: 3 } })
    expect(w.find('[rel="prev"]').exists()).toBe(false)
    expect(w.find('[rel="next"]').attributes('href')).toBe('/artigos?pagina=2')
    expect(w.text()).toContain('Página 1 de 3')
  })

  it('meio: mantém a categoria e volta para a página 1 sem ?pagina', async () => {
    const w = await mountSuspended(ArticlePagination, { props: { page: 2, total: 3, category: 'vendas' } })
    expect(w.find('[rel="prev"]').attributes('href')).toBe('/artigos?categoria=vendas')
    expect(w.find('[rel="next"]').attributes('href')).toBe('/artigos?categoria=vendas&pagina=3')
  })

  it('última página: só "Mais recentes"', async () => {
    const w = await mountSuspended(ArticlePagination, { props: { page: 3, total: 3 } })
    expect(w.find('[rel="next"]').exists()).toBe(false)
    expect(w.find('[rel="prev"]').attributes('href')).toBe('/artigos?pagina=2')
  })
})

describe('CtaCard', () => {
  it('é o alvo #analise e leva ao formulário', async () => {
    const w = await mountSuspended(CtaCard)
    expect(w.find('aside#analise').exists()).toBe(true)
    expect(w.find('.btn').attributes('href')).toBe(ANALISE)
  })
})

describe('CtaBand', () => {
  it('leva para o formulário de análise do site', async () => {
    const w = await mountSuspended(CtaBand)
    expect(w.find('#analise').exists()).toBe(true)
    expect(w.find('.btn').attributes('href')).toBe(ANALISE)
    expect(w.find('.btn').text()).toContain('Quero uma Análise do Meu Comercial')
  })
})
