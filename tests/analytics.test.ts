import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  goalTrend,
  summarizeNutritionRange,
  summarizeWeights,
  weightsForPeriod,
} from '../src/services/nutrition/analytics.ts'
import { summarizeDiary } from '../src/services/nutrition/food.ts'
import type { DiaryEntry } from '../src/types/nutrition.ts'
import { parseDecimal } from '../src/utils/decimal.ts'
import {
  dayNumber,
  keyFromDayNumber,
  resolvedDiaryDay,
  shiftDay,
} from '../src/utils/local-date.ts'

test('calendar day navigation covers month, year, leap day and DST boundaries', () => {
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29')
  assert.equal(shiftDay('2026-01-01', -1), '2025-12-31')
  assert.equal(shiftDay('2026-03-08', 1), '2026-03-09')
  assert.equal(dayNumber('2026-03-09') - dayNumber('2026-03-08'), 1)
  assert.equal(keyFromDayNumber(dayNumber('2026-11-01')), '2026-11-01')
  assert.equal(resolvedDiaryDay('2026-02-30', '2026-11-23'), '2026-11-23')
  assert.equal(resolvedDiaryDay('2026-11-24', '2026-11-23'), '2026-11-23')
  assert.equal(resolvedDiaryDay('2026-11-22', '2026-11-23'), '2026-11-22')
  assert.equal(parseDecimal(' 79,25 '), 79.25)
  assert.equal(parseDecimal('79.25'), 79.25)
  assert.ok(Number.isNaN(parseDecimal('79,2.5')))
})

test('analytics uses diary aggregation, keeps gaps, and counts actual zero-calorie entries', () => {
  const end = '2026-11-23'
  const entry: DiaryEntry = {
    id: 'entry',
    day: end,
    slot: 'breakfast',
    portionGrams: 125,
    food: {
      id: 'food',
      name: 'Test',
      source: 'custom',
      per100g: {
        calories: 80,
        proteinGrams: 8,
        fatGrams: 4,
        carbohydrateGrams: 10,
      },
    },
  }
  const zero: DiaryEntry = {
    ...entry,
    id: 'zero',
    day: shiftDay(end, -2),
    food: {
      ...entry.food,
      per100g: {
        calories: 0,
        proteinGrams: 0,
        fatGrams: 0,
        carbohydrateGrams: 0,
      },
    },
  }
  const outside = { ...entry, id: 'outside', day: shiftDay(end, -8) }
  const analytics = summarizeNutritionRange([entry, zero, outside], end, 7)
  assert.equal(analytics.daysLogged, 2)
  assert.equal(analytics.daily.at(-2)?.consumed, null)
  assert.equal(analytics.daily.at(-3)?.consumed?.calories, 0)
  assert.deepEqual(
    analytics.daily.at(-1)?.consumed,
    summarizeDiary([entry]).consumed,
  )
  assert.deepEqual(analytics.average, {
    calories: 50,
    proteinGrams: 5,
    fatGrams: 2.5,
    carbohydrateGrams: 6.25,
  })
  assert.equal(summarizeNutritionRange([], end, 7).average, null)
})

test('weight statistics and periods use actual chronological observations', () => {
  const weights = [
    { day: '2026-11-23', weightKg: 80 },
    { day: '2026-09-10', weightKg: 83 },
    { day: '2026-11-10', weightKg: 84 },
  ]
  assert.deepEqual(weightsForPeriod(weights, '2026-11-23', 7), [weights[0]])
  assert.deepEqual(weightsForPeriod(weights, '2026-11-23', 30), [
    weights[2],
    weights[0],
  ])
  assert.deepEqual(weightsForPeriod(weights, '2026-11-23', 90), [
    weights[1],
    weights[2],
    weights[0],
  ])
  assert.deepEqual(weightsForPeriod(weights, '2026-11-23', 'all'), [
    weights[1],
    weights[2],
    weights[0],
  ])
  const stats = summarizeWeights(weights)
  assert.deepEqual(stats, {
    start: 83,
    current: 80,
    change: -3,
    low: 80,
    high: 84,
    count: 3,
    spanDays: 74,
  })
  assert.equal(goalTrend(stats, 'weight-loss'), 'aligned')
  assert.equal(goalTrend(stats, 'weight-gain'), 'observe')
  assert.equal(
    goalTrend(summarizeWeights(weights.slice(0, 1)), 'weight-loss'),
    'observe',
  )
  assert.equal(summarizeWeights([]), null)
})
