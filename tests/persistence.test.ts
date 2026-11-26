import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import type { DiaryEntryInput, UserProfile } from '../src/types/nutrition.ts'
import { localDateKey } from '../src/utils/local-date.ts'

test('guest IndexedDB v3 supports profile and diary CRUD across reopen on HTTP LAN', async (t) => {
  const profile: UserProfile = {
    age: 30,
    sex: 'female',
    weightKg: 75,
    heightCm: 175,
    activity: 'light',
    goal: 'maintenance',
    weeklyRateKg: 0,
    targetPreference: 'standard',
  }
  const day = localDateKey()
  const custom: DiaryEntryInput = {
    day,
    slot: 'breakfast',
    portionGrams: 125,
    food: {
      name: '  Homemade porridge ',
      per100g: {
        calories: 70,
        proteinGrams: 3,
        fatGrams: 1,
        carbohydrateGrams: 11,
      },
    },
  }
  const dbName = `pohudel-persistence-${crypto.randomUUID()}`
  const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: undefined,
  })
  t.after(() => {
    Reflect.deleteProperty(crypto, 'randomUUID')
    if (original) Object.defineProperty(crypto, 'randomUUID', original)
  })
  let repository = new IndexedDbNutritionRepository(dbName)
  try {
    assert.equal(repository.diaryJournal, undefined)
    assert.equal(await repository.getSettings(), undefined)
    await repository.saveProfile(profile)
    await repository.saveProfile({ ...profile, age: 31 })
    const settings = await repository.getSettings()
    assert.deepEqual(settings?.profile, { ...profile, age: 31 })
    assert.equal(settings.plan.kind, 'calculated')
    const catalog = await repository.listFoods()
    const apple = catalog.find(({ name }) => name.includes('Apple'))
    assert.ok(apple)
    await repository.saveEntry(custom)
    await repository.saveEntry({
      ...custom,
      day: '2020-01-01',
      food: { foodId: apple.id },
    })
    repository.close()

    repository = new IndexedDbNutritionRepository(dbName)
    assert.deepEqual(await repository.getSettings(), settings)
    assert.deepEqual(await repository.listWeights(), [{ day, weightKg: 75 }])
    const [entry] = await repository.listDiary(day)
    assert.ok(entry)
    assert.match(
      entry.id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    assert.equal(entry.food.name, 'Homemade porridge')
    assert.equal(entry.portionGrams, 125)
    assert.equal(
      (await repository.listDiary('2020-01-01'))[0]?.food.id,
      apple.id,
    )
    assert.equal((await repository.listFoods()).length, catalog.length + 1)

    await repository.saveEntry(
      { ...custom, slot: 'lunch', portionGrams: 200 },
      entry.id,
    )
    await repository.saveProfile({ ...profile, weightKg: 74.5 })
    assert.equal((await repository.listFoods()).length, catalog.length + 1)
    repository.close()

    repository = new IndexedDbNutritionRepository(dbName)
    assert.equal((await repository.listDiary(day))[0]?.slot, 'lunch')
    assert.equal((await repository.listDiary(day))[0]?.portionGrams, 200)
    assert.deepEqual(await repository.listWeights(), [{ day, weightKg: 74.5 }])
    await repository.deleteEntry(entry.id)
    await assert.rejects(
      repository.saveEntry(custom, entry.id),
      /no longer exists/,
    )
    repository.close()

    repository = new IndexedDbNutritionRepository(dbName)
    assert.deepEqual(await repository.listDiary(day), [])
    assert.equal((await repository.listFoods()).length, catalog.length + 1)
  } finally {
    await repository.deleteDatabase()
  }
})

test('failed writes leave previously saved data intact', async () => {
  const repository = new IndexedDbNutritionRepository(
    `pohudel-validation-${crypto.randomUUID()}`,
  )
  try {
    const input: DiaryEntryInput = {
      day: localDateKey(),
      slot: 'snacks',
      portionGrams: 100,
      food: { foodId: 'missing' },
    }
    const count = (await repository.listFoods()).length
    await assert.rejects(repository.saveEntry(input), /unavailable/)
    assert.deepEqual(await repository.listDiary(input.day), [])
    assert.equal((await repository.listFoods()).length, count)
  } finally {
    await repository.deleteDatabase()
  }
})
