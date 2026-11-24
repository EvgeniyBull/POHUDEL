import { createInstance } from 'i18next'
import type { Resource } from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Language } from '../types/nutrition.ts'
import en from './locales/en.json' with { type: 'json' }
import ru from './locales/ru.json' with { type: 'json' }

export const translations = { en, ru }

export function detectLanguage(preferences: readonly string[]): Language {
  for (const preference of preferences) {
    const code = preference.toLowerCase().split('-')[0]
    if (code === 'ru' || code === 'en') return code
  }
  return 'en'
}

export function createLocalization(
  language: Language,
  resources: Resource = { en: { translation: en }, ru: { translation: ru } },
) {
  const instance = createInstance().use(initReactI18next)
  const ready = instance.init({
    lng: language,
    supportedLngs: ['en', 'ru'],
    fallbackLng: 'en',
    resources,
    initAsync: false,
    interpolation: { escapeValue: false },
  })
  return { instance, ready }
}

const defaultLanguage =
  typeof navigator === 'undefined' ? 'en' : detectLanguage(navigator.languages)
export const localization = createLocalization(defaultLanguage)
