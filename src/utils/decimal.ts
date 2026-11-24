export function parseDecimal(value: string) {
  const text = value.trim()
  return /^\d+(?:[.,]\d+)?$/.test(text)
    ? Number(text.replace(',', '.'))
    : Number.NaN
}
