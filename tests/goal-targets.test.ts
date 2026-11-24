import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import {
  goalMode,
  macroEnergy,
  planNutrients,
  recordGoal,
  selectedPlan,
  targetsForDay,
} from '../src/services/nutrition/goal-targets.ts'
import type { ProfileSettings, UserProfile } from '../src/types/nutrition.ts'
import { localDateKey } from '../src/utils/local-date.ts'

const profile: UserProfile = {
  sex: 'female',
  age: 29,
  heightCm: 169,
  weightKg: 74,
  activity: 'moderate',
  goal: 'maintenance',
  weeklyRateKg: 0,
  targetPreference: 'standard',
}
const custom = {
  calories: 2100,
  proteinGrams: 100,
  carbohydrateGrams: 200,
  fatGrams: 80,
}

test('automatic remains safety-aware and custom macro rounding never changes the entered target', () => {
  const auto = selectedPlan(profile, { mode: 'automatic' })
  assert.equal(auto.kind, 'calculated')
  assert.throws(() => selectedPlan(null, { mode: 'automatic' }))
  assert.deepEqual(
    selectedPlan({ ...profile, age: 17 }, { mode: 'automatic' }),
    { kind: 'tracking-only', reason: 'age' },
  )
  assert.deepEqual(
    selectedPlan(
      { ...profile, targetPreference: 'tracking-only' },
      { mode: 'automatic' },
    ),
    { kind: 'tracking-only', reason: 'preference' },
  )
  assert.equal(macroEnergy(custom), 1920)
  assert.deepEqual(
    planNutrients(selectedPlan(null, { mode: 'custom', custom })),
    custom,
  )
  assert.equal(planNutrients(selectedPlan(null, { mode: 'none' })), null)
  assert.throws(() =>
    selectedPlan(null, {
      mode: 'custom',
      custom: { ...custom, calories: 999 },
    }),
  )
  assert.throws(() =>
    selectedPlan(null, { mode: 'custom', custom: { ...custom, fatGrams: -1 } }),
  )
})

test('history keeps known targets by effective local date and represents periods without a target', () => {
  const plan = selectedPlan(profile, { mode: 'custom', custom })
  const first: ProfileSettings = {
    profile,
    plan,
    goals: recordGoal(
      undefined,
      { mode: 'custom', custom },
      plan,
      '2026-01-02',
    ),
  }
  const next = selectedPlan(profile, { mode: 'none' })
  const last = {
    profile,
    plan: next,
    goals: recordGoal(first, { mode: 'none' }, next, '2026-01-05'),
  }
  assert.deepEqual(targetsForDay(last, '2026-01-03', '2026-01-07'), custom)
  assert.equal(targetsForDay(last, '2026-01-01', '2026-01-07'), null)
  assert.equal(targetsForDay(last, '2026-01-06', '2026-01-07'), null)
  assert.deepEqual(last.goals.custom, custom)
})

test('profileless tracking, switching modes, profile edits and JSON keep the diary and custom settings', async () => {
  const repository = new IndexedDbNutritionRepository(
    `goals-${crypto.randomUUID()}`,
  )
  const day = localDateKey()
  try {
    await repository.saveGoalSelection({ mode: 'none' })
    assert.equal((await repository.getSettings())?.profile, null)
    await repository.saveEntry({
      day,
      slot: 'lunch',
      portionGrams: 100,
      food: {
        name: 'Fixture',
        per100g: {
          calories: 100,
          proteinGrams: 4,
          carbohydrateGrams: 12,
          fatGrams: 4,
        },
      },
    })
    await repository.saveGoalSelection(
      { mode: 'custom', custom },
      await repository.getSettings(),
    )
    await repository.saveProfile(profile, await repository.getSettings())
    const prior = await repository.getSettings()
    assert.ok(prior)
    assert.deepEqual(planNutrients(prior.plan), custom)
    await repository.saveGoalSelection({ mode: 'automatic' }, prior)
    const automatic = await repository.getSettings()
    assert.ok(automatic)
    assert.equal(goalMode(automatic), 'automatic')
    assert.deepEqual(automatic.goals?.custom, custom)
    await assert.rejects(
      repository.saveProfile({ ...profile, age: profile.age + 1 }, prior),
      /changed/,
    )
    await assert.rejects(
      repository.saveGoalSelection({ mode: 'none' }, prior),
      /changed/,
    )
    await repository.saveGoalSelection({ mode: 'none' }, automatic)
    await repository.saveGoalSelection(
      { mode: 'custom', custom },
      await repository.getSettings(),
    )
    const snapshot = await repository.exportData()
    assert.equal(snapshot.diary.length, 1)
    assert.equal(snapshot.settings?.goals?.mode, 'custom')
    assert.equal(snapshot.settings?.goals?.custom?.calories, 2100)
  } finally {
    await repository.deleteDatabase()
  }
})
