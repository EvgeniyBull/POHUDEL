import { DomainError } from './DomainError.ts'
export function localDateKey(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`
}

export function assertDiaryDay(day: string, today = localDateKey()) {
  const date = new Date(`${day}T12:00:00`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    localDateKey(date) !== day ||
    day > today ||
    day < '0001-01-01'
  ) {
    throw new DomainError('errors.day', 'Select a valid date up to today.')
  }
}

export function dateFromKey(day: string) {
  return new Date(`${day}T12:00:00`)
}

export function shiftDay(day: string, offset: number) {
  const date = dateFromKey(day)
  date.setDate(date.getDate() + offset)
  return localDateKey(date)
}

export function resolvedDiaryDay(value: string | null, today: string) {
  if (!value) return today
  try {
    assertDiaryDay(value, today)
    return value
  } catch {
    return today
  }
}

export function dayNumber(day: string) {
  return Date.parse(`${day}T00:00:00Z`) / 86_400_000
}

export function keyFromDayNumber(day: number) {
  return new Date(day * 86_400_000).toISOString().slice(0, 10)
}
