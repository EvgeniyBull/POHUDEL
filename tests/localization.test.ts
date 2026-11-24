import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createLocalization,
  detectLanguage,
  translations,
} from '../src/i18n/index.ts'
import { formatDay, formatNumber } from '../src/utils/format.ts'
import { dateFromKey } from '../src/utils/local-date.ts'

function keys(object: object, prefix = ''): string[] {
  return Object.entries(object).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return typeof value === 'string' ? [path] : keys(value, path)
  })
}

test('both bundled languages share the full translation catalog and switch on demand', async () => {
  assert.deepEqual(keys(translations.en).sort(), keys(translations.ru).sort())
  const { instance, ready } = createLocalization('en')
  await ready
  assert.equal(instance.t('navigation.home'), 'Home')
  await instance.changeLanguage('ru')
  assert.equal(instance.t('navigation.home'), 'Главная')
  assert.equal(instance.t('dashboard.greeting'), 'Привет, атлет!')
  assert.equal(instance.t('common.recordCount', { count: 1 }), '1 запись')
  assert.equal(instance.t('common.recordCount', { count: 2 }), '2 записи')
  assert.equal(instance.t('common.recordCount', { count: 11 }), '11 записей')
  assert.equal(instance.t('common.recordCount', { count: 21 }), '21 запись')
  await instance.changeLanguage('en')
  assert.equal(instance.t('common.recordCount', { count: 2 }), '2 entries')
})

test('locale detection keeps preferred supported language and absent keys fall back to English', async () => {
  assert.equal(detectLanguage(['uk-UA', 'ru-RU', 'en-US']), 'ru')
  assert.equal(detectLanguage(['en-GB', 'ru-RU']), 'en')
  assert.equal(detectLanguage(['de-DE']), 'en')
  const { instance, ready } = createLocalization('ru', {
    en: { translation: { missing: 'English fallback' } },
    ru: { translation: { present: 'Русский' } },
  })
  await ready
  assert.equal(instance.t('present'), 'Русский')
  assert.equal(instance.t('missing'), 'English fallback')
})

test('dates and decimal numbers use the interface locale', () => {
  const date = dateFromKey('2026-11-23')
  assert.equal(formatDay(date, 'en'), 'Monday, November 23')
  assert.equal(formatDay(date, 'ru'), 'Понедельник, 23 ноября')
  assert.equal(formatNumber(79.25, 'en'), '79.25')
  assert.equal(formatNumber(79.25, 'ru'), '79,25')
})
