export default defineCachedEventHandler(
  async (event) => {
    const api = backend(event)
    const [articles, categories, testimonials] = await Promise.all([
      api.allArticles(),
      api.categories(),
      api.testimonials(),
    ]).catch((e) => {
      throw upstreamFailure(e)
    })
    setResponseHeader(event, 'content-type', 'application/xml; charset=utf-8')
    return buildSitemap(api.blogUrl, [
      { path: '/' },
      { path: '/artigos' },
      ...categories.map((c) => ({ path: `/artigos?categoria=${encodeURIComponent(c.slug)}` })),
      ...articles.map((a) => ({ path: `/artigos/${a.slug}`, lastmod: a.published_at })),
      ...testimonials.map((t) => ({ path: `/clientes/${t.slug}`, lastmod: t.published_at })),
    ])
  },
  { maxAge: 3600 },
)
