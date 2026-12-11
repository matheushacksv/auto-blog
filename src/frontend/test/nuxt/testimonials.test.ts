import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import TestimonialCard from '~/components/TestimonialCard.vue'
import TestimonialsSection from '~/components/TestimonialsSection.vue'
import { testimonialFactory } from '../fixtures'

const mountCard = (over = {}) => mountSuspended(TestimonialCard, { props: { testimonial: testimonialFactory(over) } })

describe('TestimonialCard', () => {
  it.each([
    [{ has_story: true }, 'Ler o case'],
    [{ has_story: false }, 'Ver depoimento'],
  ])('o card inteiro leva a /clientes/{slug} (%j)', async (over, cta) => {
    const w = await mountCard({ ...over, slug: 'acme', customer_name: 'Ana Souza' })
    const link = w.find('a.stretched')
    expect(link.attributes('href')).toBe('/clientes/acme')
    expect(link.text()).toContain(cta)
    // O nome do cliente entra no nome acessível do link.
    expect(link.find('.sr-only').text()).toBe('de Ana Souza')
  })

  it('citação em blockquote dentro de figure, com nome na figcaption', async () => {
    const w = await mountCard({ customer_name: 'Ana Souza', quote: 'Mudou nossa rotina.' })
    expect(w.element.tagName).toBe('FIGURE')
    expect(w.find('figure > blockquote').text()).toBe('Mudou nossa rotina.')
    expect(w.find('figcaption .name').text()).toBe('Ana Souza')
  })

  it('com foto: img lazy decorativa (o nome está em texto)', async () => {
    const w = await mountCard({ photo_url: 'https://cdn.example.com/ana.jpg' })
    const img = w.find('figcaption img')
    expect(img.attributes('src')).toBe('https://cdn.example.com/ana.jpg')
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.attributes('alt')).toBe('')
    expect(w.find('.initials').exists()).toBe(false)
  })

  it('sem foto: iniciais', async () => {
    const w = await mountCard({ customer_name: 'Ana Souza', photo_url: null })
    expect(w.find('img').exists()).toBe(false)
    expect(w.find('.initials').text()).toBe('AS')
  })

  it('foto que falha ao carregar cai para as iniciais', async () => {
    const w = await mountCard({ customer_name: 'Ana Souza', photo_url: 'https://cdn.example.com/quebrada.jpg' })
    await w.find('img').trigger('error')
    expect(w.find('img').exists()).toBe(false)
    expect(w.find('.initials').text()).toBe('AS')
  })

  it.each([
    [{ role: 'Diretora', company: 'Acme' }, 'Diretora · Acme'],
    [{ role: 'Diretora', company: '' }, 'Diretora'],
    [{ role: '', company: 'Acme' }, 'Acme'],
  ])('cargo e empresa %j -> "%s"', async (over, expected) => {
    const w = await mountCard(over)
    expect(w.find('.byline').text()).toBe(expected)
  })

  it('sem cargo e sem empresa não renderiza a linha', async () => {
    const w = await mountCard({ role: '', company: '' })
    expect(w.find('.byline').exists()).toBe(false)
  })

  it('destaque aparece com rótulo; sem destaque some', async () => {
    const w = await mountCard({ highlight: '+38%', highlight_label: 'em conversão de propostas' })
    expect(w.find('.stat-value').text()).toBe('+38%')
    expect(w.find('.stat-label').text()).toBe('em conversão de propostas')

    const semRotulo = await mountCard({ highlight: '+38%', highlight_label: '' })
    expect(semRotulo.find('.stat-value').exists()).toBe(true)
    expect(semRotulo.find('.stat-label').exists()).toBe(false)

    const sem = await mountCard({ highlight: '', highlight_label: 'solto' })
    expect(sem.find('.stat').exists()).toBe(false)
  })
})

describe('TestimonialsSection', () => {
  it('título, rótulo e um card por depoimento, inclusive com mais de três', async () => {
    const list = Array.from({ length: 5 }, (_, i) => testimonialFactory({ customer_name: `Pessoa ${i}` }))
    const w = await mountSuspended(TestimonialsSection, { props: { testimonials: list } })
    expect(w.find('section').attributes('aria-labelledby')).toBe('clientes-titulo')
    expect(w.find('.label').text()).toBe('Clientes')
    expect(w.find('h2#clientes-titulo').text()).toContain('mudou no comercial')
    expect(w.findAll('figure.testimonial-card').map((f) => f.find('.name').text())).toEqual(
      list.map((t) => t.customer_name),
    )
  })
})
