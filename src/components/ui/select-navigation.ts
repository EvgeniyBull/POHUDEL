export function moveOption(current: number, key: string, count: number) {
  if (!count) return -1
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowUp')
    return current < 0 ? count - 1 : Math.max(0, current - 1)
  return Math.min(count - 1, current + 1)
}

export function findOption(
  labels: readonly string[],
  prefix: string,
  from: number,
) {
  for (let offset = 1; offset <= labels.length; offset++) {
    const index = (from + offset) % labels.length
    if (
      labels[index]?.toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase())
    )
      return index
  }
  return -1
}
