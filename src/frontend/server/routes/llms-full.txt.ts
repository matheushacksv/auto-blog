export default defineCachedEventHandler(
  async (event) => {
    const api = backend(event)
    const [articles, testimonials] = await Promise.all([api.allArticles(), api.testimonials()]).catch((e) => {
      throw upstreamFailure(e)
    })
    // Detalhe de cada item (conteúdo vem só dele); cases sem história ficam de fora.
    const [fullArticles, cases] = await Promise.all([
      api.articleDetails(articles),
      api.testimonialDetails(testimonials.filter((t) => t.has_story)),
    ])
    setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
    return buildLlmsFull(api.blogUrl, fullArticles, cases)
  },
  { maxAge: 3600 },
)
