import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assertDiaryEntry,
  calculatePortion,
  summarizeDiary,
} from '../src/services/nutrition/food.ts'
import type {
  DiaryEntry,
  DiaryEntryInput,
  Food,
} from '../src/types/nutrition.ts'
import { localDateKey } from '../src/utils/local-date.ts'

const food: Food = {
  id: 'test-food',
  source: 'custom',
  name: 'Test food',
  per100g: {
    calories: 200,
    proteinGrams: 12,
    fatGrams: 8,
    carbohydrateGrams: 20,
  },
}

test('scales all food nutrients to the exact portion before rounding for display', () => {
  assert.deepEqual(calculatePortion(food.per100g, 125), {
    calories: 250,
    proteinGrams: 15,
    fatGrams: 10,
    carbohydrateGrams: 25,
  })
  assert.equal(calculatePortion(food.per100g, 0.25).calories, 0.5)
  assert.throws(() => calculatePortion(food.per100g, 0), /portion/)
  assert.throws(
    () => calculatePortion(food.per100g, Number.POSITIVE_INFINITY),
    /portion/,
  )
})

test('aggregates all entries by meal and for the selected day', () => {
  const day = localDateKey()
  const entries: DiaryEntry[] = [
    { day, id: 'a', slot: 'breakfast', food, portionGrams: 50 },
    { day, id: 'b', slot: 'breakfast', food, portionGrams: 25 },
    { day, id: 'c', slot: 'snacks', food, portionGrams: 25 },
  ]
  const { consumed, meals } = summarizeDiary(entries)
  assert.deepEqual(consumed, food.per100g)
  assert.equal(
    meals.find(({ slot }) => slot === 'breakfast')?.nutrients.calories,
    150,
  )
  assert.equal(meals.find(({ slot }) => slot === 'breakfast')?.foods.length, 2)
  assert.equal(summarizeDiary([]).consumed.calories, 0)
})

test('checks diary dates, custom food names, and nutrient bounds', () => {
  const input: DiaryEntryInput = {
    day: localDateKey(),
    slot: 'dinner',
    portionGrams: 100,
    food,
  }
  assert.doesNotThrow(() => assertDiaryEntry(input))
  assert.throws(
    () => assertDiaryEntry({ ...input, day: '2020-02-30' }),
    /valid date/,
  )
  assert.throws(
    () => assertDiaryEntry({ ...input, day: '9999-01-01' }),
    /valid date/,
  )
  assert.throws(
    () => assertDiaryEntry({ ...input, food: { ...food, name: ' ' } }),
    /food name/,
  )
  assert.throws(
    () =>
      assertDiaryEntry({
        ...input,
        food: { ...food, per100g: { ...food.per100g, fatGrams: 99 } },
      }),
    /100 g/,
  )
  assert.throws(
    () =>
      assertDiaryEntry({
        ...input,
        food: { ...food, per100g: { ...food.per100g, calories: 1000 } },
      }),
    /900/,
  )
})
