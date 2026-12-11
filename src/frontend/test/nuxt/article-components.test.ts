import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import ArticleBody from '~/components/ArticleBody.vue'
import ArticleSources from '~/components/ArticleSources.vue'
import ArticleToc from '~/components/ArticleToc.vue'
import ShareLinks from '~/components/ShareLinks.vue'

afterEach(() => vi.unstubAllGlobals())

describe('ArticleBody', () => {
  it('injeta o HTML renderizado dentro de .prose', async () => {
    const w = await mountSuspended(ArticleBody, { props: { html: '<h2 id="a">A</h2><p>texto</p>' } })
    expect(w.find('.prose h2#a').text()).toBe('A')
    expect(w.find('.prose p').text()).toBe('texto')
  })
})

describe('ArticleToc', () => {
  const items = [
    { id: 'um', text: 'Um' },
    { id: 'dois', text: 'Dois' },
  ]

  it('lista as âncoras dos subtítulos', async () => {
    const w = await mountSuspended(ArticleToc, { props: { items } })
    expect(w.find('#toc-titulo').text()).toBe('Neste artigo')
    expect(w.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Um', '#um'],
      ['Dois', '#dois'],
    ])
  })

  it('com um subtítulo só, não vale um sumário', async () => {
    const w = await mountSuspended(ArticleToc, { props: { items: items.slice(0, 1) } })
    expect(w.find('nav').exists()).toBe(false)
  })

  it('marca o subtítulo em leitura', async () => {
    let callback: IntersectionObserverCallback = () => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: IntersectionObserverCallback) { callback = cb }
        observe() {}
        disconnect() {}
      },
    )
    document.body.innerHTML = '<h2 id="um">Um</h2><h2 id="dois">Dois</h2>'
    const w = await mountSuspended(ArticleToc, { props: { items } })

    const entry = (id: string, isIntersecting: boolean) =>
      ({ target: document.getElementById(id)!, isIntersecting }) as unknown as IntersectionObserverEntry
    callback([entry('dois', true)], {} as IntersectionObserver)
    await flushPromises()
    expect(w.find('[aria-current="location"]').text()).toBe('Dois')

    callback([entry('um', true)], {} as IntersectionObserver)
    await flushPromises()
    expect(w.find('[aria-current="location"]').text()).toBe('Um')
    document.body.innerHTML = ''
  })
})

describe('ShareLinks', () => {
  const props = { title: 'Follow-up & vendas', url: 'https://blog.example.com/artigos/follow-up' }

  it('LinkedIn e WhatsApp com URL e título codificados', async () => {
    const w = await mountSuspended(ShareLinks, { props })
    const [linkedin, whatsapp] = w.findAll('a')
    expect(linkedin!.attributes('href')).toBe(
      'https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fblog.example.com%2Fartigos%2Ffollow-up',
    )
    expect(whatsapp!.attributes('href')).toBe(
      'https://wa.me/?text=Follow-up%20%26%20vendas%20https%3A%2F%2Fblog.example.com%2Fartigos%2Ffollow-up',
    )
    for (const a of [linkedin!, whatsapp!]) expect(a.attributes('rel')).toBe('noopener noreferrer')
  })

  it('copia o link e avisa', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const w = await mountSuspended(ShareLinks, { props })
    await w.find('button').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(props.url)
    expect(w.find('button').attributes('aria-label')).toBe('Link copiado')
    expect(w.find('[aria-live]').text()).toBe('Link copiado')
  })

  it('sem permissão de clipboard, não quebra', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('negado')) } })
    const w = await mountSuspended(ShareLinks, { props })
    await w.find('button').trigger('click')
    await flushPromises()
    expect(w.find('button').attributes('aria-label')).toBe('Copiar link')
  })
})

describe('ArticleSources', () => {
  it('lista só as fontes http(s), em nova aba e com nofollow', async () => {
    const w = await mountSuspended(ArticleSources, {
      props: { sources: ['https://www.example.com/pesquisa', 'javascript:alert(1)'] },
    })
    const links = w.findAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]!.attributes('href')).toBe('https://www.example.com/pesquisa')
    expect(links[0]!.attributes('rel')).toBe('noopener noreferrer nofollow')
    expect(w.find('.host').text()).toBe('example.com')
  })

  it('sem fontes válidas, a seção some', async () => {
    const w = await mountSuspended(ArticleSources, { props: { sources: [] } })
    expect(w.find('section').exists()).toBe(false)
  })
})
