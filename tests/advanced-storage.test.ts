import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import Dexie from 'dexie'
import { calculateNutritionPlan } from '../src/services/nutrition/calculator.ts'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import type {
  DiaryEntry,
  DiaryEntryInput,
  Food,
  UserProfile,
} from '../src/types/nutrition.ts'
import { localDateKey, shiftDay } from '../src/utils/local-date.ts'

const profile: UserProfile = {
  sex: 'male',
  age: 34,
  heightCm: 177,
  weightKg: 86,
  activity: 'light',
  goal: 'maintenance',
  weeklyRateKg: 0,
  targetPreference: 'standard',
}
const today = localDateKey()
const yesterday = shiftDay(today, -1)
const apple: Food = {
  id: 'prior-food',
  name: 'Stored food',
  source: 'custom',
  per100g: {
    calories: 90,
    proteinGrams: 2,
    fatGrams: 3,
    carbohydrateGrams: 12,
  },
}

test('version 2 upgrades existing profile, targets, diary, catalog, and weight without data loss', async () => {
  const name = `migration-${crypto.randomUUID()}`
  const db = new Dexie(name)
  db.version(1).stores({
    settings: 'id',
    foods: 'id, &signature',
    entries: 'id, day',
    weights: 'day',
  })
  const plan = calculateNutritionPlan(profile)
  const original: DiaryEntry = {
    id: 'prior-entry',
    day: yesterday,
    slot: 'lunch',
    food: apple,
    portionGrams: 125,
  }
  await db.table('settings').put({ id: 'local', profile, plan })
  await db.table('foods').put({ ...apple, signature: 'prior-signature' })
  await db.table('entries').put(original)
  await db.table('weights').put({ day: yesterday, weightKg: 86 })
  db.close()

  let repository = new IndexedDbNutritionRepository(name)
  try {
    assert.deepEqual(await repository.getSettings(), { profile, plan })
    assert.deepEqual(
      await repository.listMeal({ day: yesterday, slot: 'lunch' }),
      [original],
    )
    assert.deepEqual(await repository.listWeights(), [
      { day: yesterday, weightKg: 86 },
    ])
    assert.equal(
      (await repository.listFoods())[0]?.lastUsedAt,
      Date.parse(yesterday),
    )
    assert.equal(await repository.getLanguage(), undefined)
    await repository.setLanguage('ru')
    await repository.setFavorite(apple.id, true)
    repository.close()

    repository = new IndexedDbNutritionRepository(name)
    assert.equal(await repository.getLanguage(), 'ru')
    assert.equal((await repository.listFoods())[0]?.favorite, true)
    await repository.setFavorite(apple.id, false)
    await repository.setLanguage('en')
    assert.equal((await repository.listFoods()).length, 1)
    assert.equal((await repository.listFoods())[0]?.favorite, false)
    assert.equal(await repository.getLanguage(), 'en')
  } finally {
    await repository.deleteDatabase()
  }
})

test('recent foods persist, and copied meals are independent and deduplicated transactionally', async () => {
  const name = `meals-${crypto.randomUUID()}`
  let repository = new IndexedDbNutritionRepository(name)
  const source = { day: yesterday, slot: 'breakfast' } as const
  const destination = { day: today, slot: 'lunch' } as const
  const input: DiaryEntryInput = {
    ...source,
    food: { name: apple.name, per100g: apple.per100g },
    portionGrams: 100,
  }
  try {
    await repository.saveEntry(input)
    const preview = await repository.listMeal(source)
    const original = preview[0]
    assert.ok(original)
    const results = await Promise.all([
      repository.copyMeal(source, destination, preview),
      repository.copyMeal(source, destination, preview),
    ])
    assert.deepEqual(results.map(({ added }) => added).sort(), [0, 1])
    const [copy] = await repository.listMeal(destination)
    assert.ok(copy)
    assert.notEqual(copy.id, original.id)
    await repository.saveEntry(
      { ...destination, food: { foodId: original.food.id }, portionGrams: 175 },
      copy.id,
    )
    assert.equal((await repository.listMeal(source))[0]?.portionGrams, 100)
    assert.equal((await repository.listMeal(destination))[0]?.portionGrams, 175)
    await repository.saveEntry({ ...input, portionGrams: 130 }, original.id)
    await assert.rejects(
      repository.copyMeal(source, destination, preview),
      /changed/,
    )
    assert.equal((await repository.listDiaryRange(yesterday, today)).length, 2)
    await repository.deleteEntry(copy.id)
    assert.equal((await repository.listDiary(today)).length, 0)
    assert.equal((await repository.listDiary(yesterday)).length, 1)
    repository.close()

    repository = new IndexedDbNutritionRepository(name)
    const foods = await repository.listFoods()
    assert.equal(foods.filter(({ name }) => name === apple.name).length, 1)
    assert.ok(foods.find(({ id }) => id === original.food.id)?.lastUsedAt)
  } finally {
    await repository.deleteDatabase()
  }
})

test('weight CRUD synchronizes only the latest measurement without silently recalculating targets', async () => {
  const repository = new IndexedDbNutritionRepository(
    `weights-${crypto.randomUUID()}`,
  )
  const older = shiftDay(today, -9)
  try {
    await repository.saveProfile(profile)
    const startPlan = (await repository.getSettings())?.plan
    await repository.saveWeight({ day: older, weightKg: 90, note: 'Baseline' })
    assert.equal((await repository.getSettings())?.profile?.weightKg, 86)
    await assert.rejects(
      repository.saveWeight({ day: today, weightKg: 87 }),
      /already exists/,
    )
    await repository.saveWeight(
      { day: today, weightKg: 85.5, note: 'Latest' },
      today,
    )
    assert.equal((await repository.getSettings())?.profile?.weightKg, 85.5)
    await repository.saveWeight(
      { day: yesterday, weightKg: 89, note: 'Moved' },
      older,
    )
    assert.deepEqual(
      (await repository.listWeights()).map(({ day }) => day),
      [today, yesterday],
    )
    assert.deepEqual((await repository.getSettings())?.plan, startPlan)
    await repository.deleteWeight(today)
    const settings = await repository.getSettings()
    assert.equal(settings?.profile?.weightKg, 89)
    assert.deepEqual(settings.plan, startPlan)
    assert.equal((await repository.listWeights())[0]?.note, 'Moved')
    assert.ok(settings.profile)
    await repository.saveProfile(settings.profile)
    assert.notDeepEqual((await repository.getSettings())?.plan, startPlan)
    await repository.deleteWeight(yesterday)
    assert.deepEqual(await repository.listWeights(), [])
    assert.equal((await repository.getSettings())?.profile?.weightKg, 89)
  } finally {
    await repository.deleteDatabase()
  }
})
