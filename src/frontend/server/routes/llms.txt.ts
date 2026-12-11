export default defineCachedEventHandler(
  async (event) => {
    const api = backend(event)
    const [articles, testimonials, categories] = await Promise.all([
      api.allArticles(),
      api.testimonials(),
      api.categories(),
    ]).catch((e) => {
      throw upstreamFailure(e)
    })
    setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
    return buildLlmsTxt(api.blogUrl, { articles, testimonials, categories })
  },
  { maxAge: 3600 },
)
