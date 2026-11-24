import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  calorieBalance,
  progressPercent,
  sumNutrition,
} from '../src/services/nutrition/totals.ts'

test('sums meal nutrients and starts with zero', () => {
  const nutrients = {
    calories: 120,
    proteinGrams: 8,
    fatGrams: 4,
    carbohydrateGrams: 13,
  }
  assert.deepEqual(sumNutrition([]), {
    calories: 0,
    proteinGrams: 0,
    fatGrams: 0,
    carbohydrateGrams: 0,
  })
  assert.deepEqual(sumNutrition([{ nutrients }, { nutrients }]), {
    calories: 240,
    proteinGrams: 16,
    fatGrams: 8,
    carbohydrateGrams: 26,
  })
})

test('distinguishes calories remaining and calories over target', () => {
  assert.deepEqual(calorieBalance(1400, 2000), {
    remaining: 600,
    overTarget: 0,
  })
  assert.deepEqual(calorieBalance(2200, 2000), {
    remaining: 0,
    overTarget: 200,
  })
  assert.deepEqual(calorieBalance(2000, 2000), { remaining: 0, overTarget: 0 })
})

test('bounds visual progress and handles unavailable goals', () => {
  assert.equal(progressPercent(200, 400), 50)
  assert.equal(progressPercent(700, 400), 100)
  assert.equal(progressPercent(-25, 400), 0)
  assert.equal(progressPercent(200, 0), 0)
  assert.equal(progressPercent(Number.NaN, 400), 0)
})
