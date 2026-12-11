export default defineCachedEventHandler(
  (event) => {
    setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
    return buildRobots(String(useRuntimeConfig(event).public.blogUrl))
  },
  { maxAge: 3600 },
)
