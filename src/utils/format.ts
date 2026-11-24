import type { Language } from '../types/nutrition.ts'

const tags = { en: 'en-US', ru: 'ru-RU' }
const options = { maximumFractionDigits: 2 }
const numbers = {
  en: new Intl.NumberFormat(tags.en, options),
  ru: new Intl.NumberFormat(tags.ru, options),
}
const signedNumbers = {
  en: new Intl.NumberFormat(tags.en, { ...options, signDisplay: 'exceptZero' }),
  ru: new Intl.NumberFormat(tags.ru, { ...options, signDisplay: 'exceptZero' }),
}
const dates = {
  en: new Intl.DateTimeFormat(tags.en, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }),
  ru: new Intl.DateTimeFormat(tags.ru, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }),
}
const shortDates = {
  en: new Intl.DateTimeFormat(tags.en, { month: 'short', day: 'numeric' }),
  ru: new Intl.DateTimeFormat(tags.ru, { month: 'short', day: 'numeric' }),
}

const calendarDates = {
  en: new Intl.DateTimeFormat(tags.en, { dateStyle: 'medium' }),
  ru: new Intl.DateTimeFormat(tags.ru, { dateStyle: 'medium' }),
}

export function formatNumber(value: number, language: Language = 'en') {
  return numbers[language].format(value)
}

export function formatSigned(value: number, language: Language) {
  return signedNumbers[language].format(value)
}

export function formatDay(value: Date, language: Language = 'en') {
  const date = dates[language].format(value)
  return date.charAt(0).toLocaleUpperCase(tags[language]) + date.slice(1)
}

export function formatShortDay(value: Date, language: Language) {
  return shortDates[language].format(value)
}

export function formatCalendarDate(value: Date, language: Language) {
  return calendarDates[language].format(value)
}
