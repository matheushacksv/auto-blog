/** Devolve `absoluteUrl(path)`: caminho do blog -> URL absoluta com a base da config. */
export function useAbsoluteUrl() {
  const { blogUrl } = useRuntimeConfig().public
  return (path = '/') => joinBlogUrl(blogUrl, path)
}
