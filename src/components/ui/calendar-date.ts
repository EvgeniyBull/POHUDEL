import {
  dateFromKey,
  dayNumber,
  keyFromDayNumber,
  localDateKey,
} from '../../utils/local-date.ts'

export const firstCalendarDay = '0001-01-01'
export const lastCalendarDay = '9999-12-31'

export function limitCalendarDay(day: string, min: string, max: string) {
  return day < min ? min : day > max ? max : day
}

export function shiftCalendarMonth(day: string, offset: number) {
  const date = dateFromKey(day)
  const dayOfMonth = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + offset)
  if (date.getFullYear() < 1) return firstCalendarDay
  if (date.getFullYear() > 9999) return lastCalendarDay
  const end = new Date(date)
  end.setMonth(end.getMonth() + 1, 0)
  date.setDate(Math.min(dayOfMonth, end.getDate()))
  return localDateKey(date)
}

export function weekdayColumn(day: string, firstWeekday: number) {
  return (dateFromKey(day).getDay() - firstWeekday + 7) % 7
}

export function calendarDays(day: string, firstWeekday: number) {
  const first = `${day.slice(0, 7)}-01`
  const start = dayNumber(first) - weekdayColumn(first, firstWeekday)
  const min = dayNumber(firstCalendarDay)
  const max = dayNumber(lastCalendarDay)
  return Array.from({ length: 42 }, (_, index) => {
    const target = start + index
    return target < min || target > max ? null : keyFromDayNumber(target)
  })
}
