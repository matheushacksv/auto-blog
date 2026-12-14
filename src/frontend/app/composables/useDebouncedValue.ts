/** Cópia de `source` que só muda depois de `delay` ms sem novas alterações. */
export function useDebouncedValue<T>(source: () => T, delay: number) {
  const value = ref(source()) as Ref<T>
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(source, (next) => {
    clearTimeout(timer)
    timer = setTimeout(() => { value.value = next }, delay)
  })
  onBeforeUnmount(() => clearTimeout(timer))
  return value
}
