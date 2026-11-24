import { useTranslation } from 'react-i18next'
import type { Food, Language } from '../types/nutrition'
import {
  formatCalendarDate,
  formatDay,
  formatNumber,
  formatShortDay,
  formatSigned,
} from '../utils/format'
import { DomainError } from '../utils/DomainError'
import { localization } from './index'

export function useLocale() {
  const { t, i18n } = useTranslation(undefined, { i18n: localization.instance })
  const language: Language = i18n.resolvedLanguage === 'ru' ? 'ru' : 'en'
  return {
    t,
    language,
    i18n,
    number: (value: number) => formatNumber(value, language),
    signed: (value: number) => formatSigned(value, language),
    day: (value: Date) => formatDay(value, language),
    shortDay: (value: Date) => formatShortDay(value, language),
    calendarDate: (value: Date) => formatCalendarDate(value, language),
    foodName: (food: Pick<Food, 'id' | 'source' | 'name' | 'localizedName'>) =>
      food.source === 'usda'
        ? t(`foods.${food.id}`, { defaultValue: food.name })
        : food.localizedName?.[language] || food.name,
    errorText: (error: unknown, fallback: string) =>
      t(error instanceof DomainError ? error.key : fallback),
  }
}
