import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  calculateBmr,
  calculateMacros,
  calculateNutritionPlan,
  calculateTdee,
} from '../src/services/nutrition/calculator.ts'
import type { Activity, UserProfile } from '../src/types/nutrition.ts'

const profile: UserProfile = {
  sex: 'male',
  age: 30,
  heightCm: 180,
  weightKg: 80,
  activity: 'moderate',
  goal: 'maintenance',
  weeklyRateKg: 0,
  targetPreference: 'standard',
}

function target(overrides: Partial<UserProfile> = {}) {
  const plan = calculateNutritionPlan({ ...profile, ...overrides })
  assert.equal(plan.kind, 'calculated')
  return plan
}

test('Mifflin–St Jeor calculates both adult formula variants and validates measurements', () => {
  assert.equal(calculateBmr(profile), 1780)
  assert.equal(calculateBmr({ ...profile, sex: 'female' }), 1614)
  assert.throws(() => calculateBmr({ ...profile, age: 20.5 }), /age/)
  assert.throws(
    () => calculateBmr({ ...profile, weightKg: Number.NaN }),
    /weight/,
  )
})

test('TDEE applies all five activity multipliers', () => {
  const expected: Record<Activity, number> = {
    sedentary: 2400,
    light: 2750,
    moderate: 3100,
    very: 3450,
    extreme: 3800,
  }
  for (const activity of Object.keys(expected) as Activity[]) {
    assert.equal(calculateTdee(2000, activity), expected[activity])
  }
  assert.throws(() => calculateTdee(-1, 'light'), /positive/)
})

test('goal and weekly rate determine daily calories', () => {
  assert.equal(target().nutrients.calories, 2759)
  assert.equal(
    target({ goal: 'weight-loss', weeklyRateKg: 0.25 }).nutrients.calories,
    2484,
  )
  assert.equal(
    target({ goal: 'weight-loss', weeklyRateKg: 0.1 }).nutrients.calories,
    2649,
  )
  assert.equal(
    target({ goal: 'weight-gain', weeklyRateKg: 0.25 }).nutrients.calories,
    3034,
  )
  assert.throws(
    () => target({ goal: 'maintenance', weeklyRateKg: 0.25 }),
    /rate/,
  )
})

test('limits loss and gain by daily change and body weight, with a calorie floor', () => {
  const loss = target({ weightKg: 120, goal: 'weight-loss', weeklyRateKg: 0.5 })
  assert.equal(loss.tdee - loss.nutrients.calories, 500)
  assert.equal(loss.rateLimited, true)
  const moderateLoss = target({ goal: 'weight-loss', weeklyRateKg: 0.5 })
  assert.equal(moderateLoss.tdee - moderateLoss.nutrients.calories, 440)
  const gain = target({ weightKg: 120, goal: 'weight-gain', weeklyRateKg: 0.5 })
  assert.equal(gain.nutrients.calories - gain.tdee, 350)
  const floor = target({
    sex: 'female',
    weightKg: 60,
    heightCm: 165,
    activity: 'sedentary',
    goal: 'weight-loss',
    weeklyRateKg: 0.5,
  })
  assert.equal(floor.nutrients.calories, 1500)
  assert.equal(floor.rateLimited, true)
})

test('withholds automatic targets for minors, opted-out profiles, low energy, and low-weight loss', () => {
  const loss: UserProfile = {
    ...profile,
    goal: 'weight-loss',
    weeklyRateKg: 0.5,
  }
  assert.deepEqual(calculateNutritionPlan({ ...loss, age: 17 }), {
    kind: 'tracking-only',
    reason: 'age',
  })
  assert.deepEqual(
    calculateNutritionPlan({ ...loss, targetPreference: 'tracking-only' }),
    { kind: 'tracking-only', reason: 'preference' },
  )
  assert.deepEqual(calculateNutritionPlan({ ...loss, weightKg: 55 }), {
    kind: 'tracking-only',
    reason: 'low-weight',
  })
  assert.deepEqual(
    calculateNutritionPlan({
      ...profile,
      sex: 'female',
      heightCm: 150,
      weightKg: 45,
      activity: 'sedentary',
    }),
    { kind: 'tracking-only', reason: 'energy' },
  )
  const nearThreshold = target({ ...loss, weightKg: 60 })
  assert.ok(nearThreshold.tdee - nearThreshold.nutrients.calories < 70)
})

test('displayed whole-gram macros match the calorie target exactly across rounding residues', () => {
  for (let calories = 1500; calories <= 5000; calories++) {
    const { proteinGrams, fatGrams, carbohydrateGrams } =
      calculateMacros(calories)
    assert.equal(
      proteinGrams * 4 + fatGrams * 9 + carbohydrateGrams * 4,
      calories,
    )
    assert.ok(Math.abs(fatGrams * 9 - calories * 0.3) <= 18)
    assert.ok(carbohydrateGrams >= 0 && Number.isInteger(carbohydrateGrams))
  }
  assert.throws(() => calculateMacros(1500.5), /whole calories/)
})
