// Opt-in live check. IndexedDB exists only in this Node process.
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import console from 'node:console'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { createClient } from '@supabase/supabase-js'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import { localDateKey, shiftDay } from '../src/utils/local-date.ts'
import { starterRecipes } from '../src/services/planner/starter-recipes.ts'
import { defaultPreferences } from '../src/services/planner/planning.ts'
import { publicSupabaseConfig } from '../src/services/supabase/client.ts'
import { openCloudRepository } from '../src/services/supabase/cloud-repository.ts'
import { CloudError } from '../src/services/supabase/cloud-errors.ts'
import { diaryFields } from '../src/services/supabase/cloud-mappers.ts'
import { accountCloud } from '../src/services/supabase/account-sync-cloud.ts'
import { SyncEngine } from '../src/services/supabase/sync-engine.ts'

const env = process.env
const config = publicSupabaseConfig(
  env.VITE_SUPABASE_URL,
  env.VITE_SUPABASE_PUBLISHABLE_KEY,
)
const owner = env.POHUDEL_TEST_A_ID?.toLowerCase()
const email = env.POHUDEL_TEST_A_EMAIL
const password = env.POHUDEL_TEST_A_PASSWORD
const databases = []
const run = randomUUID()
const fixtureIds = new Set()
let step = 'configuration'

async function verify() {
  if (
    !config ||
    config.url !== env.POHUDEL_TEST_PROJECT_ORIGIN ||
    env.POHUDEL_TEST_DISPOSABLE_ONLY !== 'yes' ||
    !email ||
    !password ||
    !owner ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(owner)
  ) {
    console.error(
      'SKIP: missing disposable-account configuration. No requests sent.',
    )
    process.exitCode = 2
    return
  }

  const scope = { project: config.url, userId: owner }
  const day = localDateKey()
  const label = (suffix) => 'phase6b-' + run + '-' + suffix
  const snapshot = (name) => ({
    id: randomUUID(),
    name,
    source: 'custom',
    per100g: {
      calories: 100,
      proteinGrams: 4,
      fatGrams: 2,
      carbohydrateGrams: 8,
    },
  })

  const guest = new IndexedDbNutritionRepository(label('guest'))
  databases.push(guest)
  const marker = snapshot(label('guest'))
  await guest.saveEntry({
    day,
    slot: 'breakfast',
    portionGrams: 73,
    food: marker,
  })
  const guestBefore = await guest.listDiary(day)
  assert.equal(guestBefore.length, 1)

  async function signedInClient() {
    let offline = false
    const sdk = createClient(config.url, config.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch(input, options) {
          if (offline)
            return Promise.reject(
              new TypeError('Simulated disconnected client'),
            )
          return globalThis.fetch(input, options)
        },
      },
    })
    const { data, error } = await sdk.auth.signInWithPassword({
      email,
      password,
    })
    assert.ok(!error && data.user?.id === owner && !data.user.is_anonymous)
    return {
      api: await openCloudRepository(sdk, owner),
      offline(value) {
        offline = value
      },
    }
  }

  function openDevice(name, connection) {
    const store = new IndexedDbNutritionRepository(name, scope)
    databases.push(store)
    const journal = store.diaryJournal
    assert.ok(journal)
    // Each simulated device has its own IndexedDB. Web Locks are covered by the browser procedure.
    journal.exclusive = async (signal, work) => {
      signal.throwIfAborted()
      return work()
    }
    return {
      store,
      journal,
      engine: new SyncEngine(journal, accountCloud(scope, connection.api)),
    }
  }

  async function cycle(device) {
    return device.engine.run(globalThis.AbortSignal.timeout(25_000))
  }

  async function drain(device) {
    for (let page = 0; page < 200; page++) {
      const result = await cycle(device)
      if (result.kind === 'unavailable') throw result.error
      assert.equal(result.kind, 'ready')
      if (result.hasMore) continue
      const state = await device.journal.snapshot()
      assert.equal(state.blocked, 0)
      assert.equal(state.conflicts.length, 0)
      if (state.count > 0 && state.retryAt <= Date.now()) continue
      assert.equal(state.count, 0)
      assert.equal(state.initialized, true)
      await device.journal.markSuccess()
      assert.ok((await device.journal.snapshot()).lastSuccess)
      return
    }
    throw new Error('Synchronization page limit exceeded')
  }

  async function expect(device, food, grams) {
    const matching = (await device.store.listDiary(day)).filter(
      (row) => row.food.name === food.name,
    )
    if (grams === null) {
      assert.equal(matching.length, 0)
      return
    }
    assert.equal(matching.length, 1)
    assert.equal(matching[0].portionGrams, grams)
    return matching[0]
  }

  step = 'verified disposable sign-in'
  const [connectionA, connectionB] = await Promise.all([
    signedInClient(),
    signedInClient(),
  ])
  const cloudEntries = connectionA.api.collection('diary_entries')
  const accountFixtures = process.argv.includes('--account-fixtures')
  if (accountFixtures) {
    step = 'empty disposable profile preflight'
    const existing = await connectionA.api.readSettings()
    assert.ok(!existing.profile && !existing.target && !existing.preferences)
    assert.equal(
      await connectionA.api
        .collection('planner_preferences')
        .get({}, { tombstone: true }),
      null,
    )
  }

  step = 'initial cloud hydration'
  const seed = snapshot(label('seed'))
  const seedId = randomUUID()
  fixtureIds.add(seedId)
  await cloudEntries.create(
    { id: seedId },
    diaryFields({
      id: seedId,
      day,
      slot: 'breakfast',
      portionGrams: 80,
      food: seed,
    }),
  )
  const deviceNameA = label('client-a')
  const deviceNameB = label('client-b')
  let a = openDevice(deviceNameA, connectionA)
  let b = openDevice(deviceNameB, connectionB)
  await drain(a)
  await drain(b)
  assert.equal((await expect(a, seed, 80)).id, seedId)
  assert.equal((await expect(b, seed, 80)).id, seedId)
  console.log('PASS: initial cloud hydration')

  step = 'A creates, B receives'
  const online = snapshot(label('online'))
  await a.store.saveEntry({
    day,
    slot: 'breakfast',
    portionGrams: 100,
    food: online,
  })
  const onlineEntry = await expect(a, online, 100)
  fixtureIds.add(onlineEntry.id)
  assert.equal(await cloudEntries.get({ id: onlineEntry.id }), null)
  assert.equal((await a.journal.snapshot()).count, 2)
  await drain(a)
  await drain(b)
  assert.equal((await expect(b, online, 100)).id, onlineEntry.id)
  console.log('PASS: local creation and second-cache propagation')

  step = 'B edits, A receives'
  await b.store.saveEntry(
    {
      day,
      slot: 'breakfast',
      portionGrams: 175,
      food: { foodId: (await expect(b, online, 100)).food.id },
    },
    onlineEntry.id,
  )
  await drain(b)
  await drain(a)
  assert.equal(
    (await cloudEntries.get({ id: onlineEntry.id })).portion_grams,
    175,
  )
  assert.equal((await expect(a, online, 175)).id, onlineEntry.id)
  console.log('PASS: reverse edit propagation')

  step = 'offline write, reopen, reconnect'
  connectionA.offline(true)
  const disconnected = snapshot(label('offline'))
  await a.store.saveEntry({
    day,
    slot: 'lunch',
    portionGrams: 120,
    food: disconnected,
  })
  const offlineEntry = await expect(a, disconnected, 120)
  fixtureIds.add(offlineEntry.id)
  await cycle(a)
  assert.equal((await a.journal.snapshot()).count, 2)
  a.store.close()
  a = openDevice(deviceNameA, connectionA)
  assert.equal((await expect(a, disconnected, 120)).id, offlineEntry.id)
  assert.equal((await a.journal.snapshot()).count, 2)
  await expect(b, disconnected, null)
  assert.equal(
    await connectionB.api
      .collection('diary_entries')
      .get({ id: offlineEntry.id }),
    null,
  )
  connectionA.offline(false)
  await a.journal.retry()
  await drain(a)
  await drain(b)
  assert.equal((await expect(b, disconnected, 120)).id, offlineEntry.id)
  b.store.close()
  b = openDevice(deviceNameB, connectionB)
  await drain(b)
  assert.equal((await expect(b, disconnected, 120)).id, offlineEntry.id)
  console.log('PASS: offline queue, reopen, reconnect, and no duplicate')

  step = 'deletion propagation'
  await b.store.deleteEntry(onlineEntry.id)
  await drain(b)
  await drain(a)
  await expect(a, online, null)
  await expect(b, online, null)
  assert.equal(await cloudEntries.get({ id: onlineEntry.id }), null)
  assert.ok(
    (await cloudEntries.get({ id: onlineEntry.id }, { tombstone: true }))
      .deleted_at,
  )
  console.log('PASS: deletion propagation and cloud tombstone')

  step = 'guest isolation and queue status'
  assert.deepEqual(await guest.listDiary(day), guestBefore)
  await expect(a, marker, null)
  await expect(b, marker, null)
  assert.equal(
    await cloudEntries.get({ id: guestBefore[0].id }, { tombstone: true }),
    null,
  )
  for (const { journal } of [a, b]) {
    const status = await journal.snapshot()
    assert.equal(status.count, 0)
    assert.equal(status.blocked, 0)
    assert.equal(status.conflicts.length, 0)
    assert.ok(status.lastSuccess)
  }
  console.log('PASS: unchanged guest diary and drained account journals')

  step = 'soft-delete only this run’s remaining test fixtures'
  for (const id of [seedId, offlineEntry.id]) {
    const row = await cloudEntries.get({ id })
    assert.ok(
      row &&
        fixtureIds.has(row.id) &&
        row.owner_id === owner &&
        typeof row.food_snapshot?.name === 'string' &&
        row.food_snapshot.name.startsWith(label('')),
    )
    await cloudEntries.remove({ id }, row.revision)
  }
  console.log(
    'PASS: authenticated Phase 6B live transport with two independent temporary caches',
  )
  if (!accountFixtures) return

  step = 'transactional account settings round trip'
  const profile = {
    sex: 'female',
    age: 36,
    heightCm: 171,
    weightKg: 72,
    activity: 'very',
    goal: 'maintenance',
    weeklyRateKg: 0,
    targetPreference: 'standard',
  }
  await a.store.saveProfile(profile, undefined, { mode: 'automatic' })
  await drain(a)
  await drain(b)
  const received = await b.store.getSettings()
  assert.deepEqual(received.profile, profile)
  const custom = {
    calories: 3491,
    proteinGrams: 218,
    carbohydrateGrams: 396,
    fatGrams: 115,
  }
  await b.store.saveGoalSelection({ mode: 'custom', custom }, received)
  await drain(b)
  await drain(a)
  assert.deepEqual((await a.store.getSettings()).plan, {
    kind: 'custom',
    nutrients: custom,
  })
  assert.deepEqual(
    (await a.store.getSettings()).goals,
    (await b.store.getSettings()).goals,
  )
  console.log(
    'PASS: account settings, automatic and custom goals, and goal history',
  )

  step = 'recipe and shopping relations'
  const starter = starterRecipes[0]
  assert.ok(starter)
  const recipeId = await a.store.planner.saveRecipe({
    ...starter,
    name: { en: label('recipe') },
  })
  await a.store.planner.setRecipeFavorite(recipeId, true)
  await a.store.planner.savePreferences({
    ...defaultPreferences,
    slots: ['dinner'],
  })
  await a.store.planner.savePlannedMeal({
    day,
    slot: 'dinner',
    recipeId,
    servings: 1.5,
  })
  const ingredient = label('shopping')
  await a.store.planner.addShopping([
    { name: { en: ingredient }, amount: 125, unit: 'g' },
  ])
  const weightDay = shiftDay(day, -1)
  await a.store.saveWeight({
    day: weightDay,
    weightKg: 72.5,
    note: label('weight'),
  })
  await drain(a)
  await drain(b)
  const recipe = (await b.store.planner.listRecipes()).find(
    (row) => row.id === recipeId,
  )
  assert.equal(recipe.favorite, true)
  assert.deepEqual(recipe.ingredients, starter.ingredients)
  const meal = (await b.store.planner.listPlan(day, day)).find(
    (row) => row.recipe.id === recipeId,
  )
  const item = (await b.store.planner.listShopping()).find(
    (row) => row.name.en === ingredient,
  )
  assert.equal(meal.servings, 1.5)
  assert.equal(item.amount, 125)
  assert.equal(
    (await b.store.listWeights()).find((row) => row.day === weightDay).weightKg,
    72.5,
  )
  await b.store.planner.setLocked(meal.id, true)
  await b.store.planner.checkShopping(item.id, true)
  await drain(b)
  await drain(a)
  assert.equal(
    (await a.store.planner.listPlan(day, day)).find((row) => row.id === meal.id)
      .locked,
    true,
  )
  assert.equal(
    (await a.store.planner.listShopping()).find((row) => row.id === item.id)
      .checked,
    true,
  )
  console.log(
    'PASS: weight, recipe and ingredients, favorites, plan preferences, locked meal and checked shopping item',
  )
}

try {
  await verify()
} catch (error) {
  console.error(
    'FAIL at ' +
      step +
      (error instanceof CloudError ? ' (' + error.kind + ')' : ''),
  )
  if (fixtureIds.size > 0)
    console.error('Test fixtures may remain under run label phase6b-' + run)
  process.exitCode = 1
} finally {
  for (const db of databases) db.close()
}
