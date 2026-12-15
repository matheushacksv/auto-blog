export default defineCachedEventHandler(
  async (event) => {
    const api = backend(event)
    const [articles, categories, testimonials, authors] = await Promise.all([
      api.allArticles(),
      api.categories(),
      api.testimonials(),
      api.authors(),
    ]).catch((e) => {
      throw upstreamFailure(e)
    })
    setResponseHeader(event, 'content-type', 'application/xml; charset=utf-8')
    return buildSitemap(api.blogUrl, [
      { path: '/' },
      { path: '/artigos' },
      ...categories.map((c) => ({ path: `/artigos?categoria=${encodeURIComponent(c.slug)}` })),
      ...articles.map((a) => ({ path: `/artigos/${a.slug}`, lastmod: a.published_at })),
      ...authors.map((a) => ({ path: authorPath(a.slug), lastmod: a.updated_at })),
      ...testimonials.map((t) => ({ path: `/clientes/${t.slug}`, lastmod: t.published_at })),
    ])
  },
  { maxAge: 3600 },
)
