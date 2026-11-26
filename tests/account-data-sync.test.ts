import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import { accountCloud } from '../src/services/supabase/account-sync-cloud.ts'
import { openCloudRepository } from '../src/services/supabase/cloud-repository.ts'
import type { Database } from '../src/services/supabase/database.types.ts'
import { SyncEngine } from '../src/services/supabase/sync-engine.ts'
import { localDateKey, shiftDay } from '../src/utils/local-date.ts'
import { starterRecipes } from '../src/services/planner/starter-recipes.ts'
import { defaultPreferences } from '../src/services/planner/planning.ts'
import { summarizeGuestData } from '../src/services/storage/guest-data.ts'
import { SyncLockBusy } from '../src/services/supabase/sync-browser.ts'

const owner = '62ed4c67-a230-4381-9dbb-823b5c75ebae'
const project = 'https://account-sync.example.test'
const scope = { userId: owner, project }
const time = '2026-11-24T00:00:00Z'
const signal = new AbortController().signal
const profile = {
  sex: 'female' as const,
  age: 36,
  heightCm: 170,
  weightKg: 72,
  activity: 'very' as const,
  goal: 'maintenance' as const,
  weeklyRateKg: 0 as const,
  targetPreference: 'standard' as const,
}
const manual = {
  calories: 3491,
  proteinGrams: 218,
  carbohydrateGrams: 396,
  fatGrams: 115,
}
type Row = Record<string, unknown> & {
  revision: string
  change_seq: string
  deleted_at: string | null
}
type Operation = {
  table: string
  key: Record<string, unknown>
  fields?: Record<string, unknown>
  expected?: string
  action: string
}

function server() {
  const tables = new Map<string, Map<string, Row>>()
  const batches: Operation[][] = []
  let sequence = 0
  function table(name: string) {
    if (!tables.has(name)) tables.set(name, new Map())
    return tables.get(name)!
  }
  function metadata(at: number, revision: string) {
    return {
      owner_id: owner,
      revision,
      change_seq: String(at),
      created_at: time,
      updated_at: time,
      deleted_at: null,
    }
  }
  function keyOf(key: Record<string, unknown>) {
    if (key.recipe_id !== undefined && key.position !== undefined)
      return String(key.recipe_id) + '/' + String(key.position).padStart(3, '0')
    return String(key.id ?? key.day ?? key.recipe_key ?? key.list_key ?? '')
  }
  function defaults(name: string) {
    if (name === 'user_preferences')
      return { language: null, goal_configuration: null }
    if (name === 'food_records')
      return {
        signature: null,
        localized_name: null,
        last_used_at: null,
        favorite: false,
      }
    if (name === 'weight_measurements') return { note: null }
    if (name === 'recipes')
      return {
        minutes: null,
        difficulty: null,
        private_photo_path: null,
        catalog_photo_id: null,
        client_created_at: null,
        tags: [],
        notes: {},
      }
    if (name === 'recipe_favorites') return { recipe_id: null }
    return {}
  }

  const client = createClient<Database>(project, 'sb_publishable_fixture', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const path = new URL(String(input)).pathname
        const body = JSON.parse(String(init?.body))
        assert.equal(body.expected_owner, owner)
        if (path.endsWith('_settings'))
          return Response.json({
            profile: table('nutrition_profiles').get('') ?? null,
            target: table('nutrition_targets').get('') ?? null,
            preferences: table('user_preferences').get('') ?? null,
          })
        if (path.endsWith('_read')) {
          const rows = table(body.relation)
          if (body.lookup) {
            const row = rows.get(keyOf(body.lookup))
            return Response.json(row ? [row] : [])
          }
          const all = [...rows.entries()]
            .filter(
              ([, row]) =>
                !body.parent_key ||
                (body.relation === 'recipe_ingredients'
                  ? row.recipe_id
                  : row.list_key) === body.parent_key,
            )
            .sort((a, b) => a[0].localeCompare(b[0]))
          return Response.json(
            (body.after_change !== undefined
              ? all
                  .filter(
                    ([, row]) =>
                      BigInt(row.change_seq) > BigInt(body.after_change),
                  )
                  .sort(
                    (a, b) => Number(a[1].change_seq) - Number(b[1].change_seq),
                  )
              : all.filter(
                  ([id]) => !body.after_key || id > keyOf(body.after_key),
                )
            )
              .map(([, row]) => row)
              .slice(0, body.page_size),
          )
        }
        assert.ok(path.endsWith('_write'))
        const operations: Operation[] = body.operations
        batches.push(operations)
        for (const operation of operations) {
          const current = table(operation.table).get(keyOf(operation.key))
          if (operation.action === 'create' && current)
            return Response.json(
              { code: '23505', message: 'duplicate fixture' },
              { status: 409 },
            )
          if (
            operation.action !== 'create' &&
            current?.revision !== operation.expected
          )
            return Response.json(
              {
                code: 'PT409',
                message: 'revision conflict',
                details: current?.revision,
              },
              { status: 409 },
            )
        }
        return Response.json(
          operations.map((operation) => {
            const records = table(operation.table)
            const key = keyOf(operation.key)
            const previous = records.get(key)
            const row = {
              ...defaults(operation.table),
              ...previous,
              ...operation.key,
              ...operation.fields,
              ...metadata(
                ++sequence,
                String(Number(previous?.revision ?? 0) + 1),
              ),
              deleted_at: operation.action === 'remove' ? time : null,
            }
            records.set(key, row)
            return row
          }),
        )
      },
    },
  })
  client.auth.getUser = async () => ({
    data: {
      user: {
        id: owner,
        aud: 'authenticated',
        created_at: time,
        app_metadata: {},
        user_metadata: {},
        is_anonymous: false,
      },
    },
    error: null,
  })
  return { client, batches }
}

async function device(
  api: Awaited<ReturnType<typeof openCloudRepository>>,
  name = 'phase6b-test-' + crypto.randomUUID(),
) {
  const db = new IndexedDbNutritionRepository(name, scope)
  const journal = db.diaryJournal ?? assert.fail('Missing account journal')
  journal.exclusive = async (_signal, work) => work()
  const engine = new SyncEngine(journal, accountCloud(scope, api))
  async function sync() {
    for (let i = 0; i < 30; i++) {
      const cycle = await engine.run(signal)
      if (cycle.kind === 'unavailable') throw cycle.error
      assert.equal(cycle.kind, 'ready')
      const snapshot = await journal.snapshot()
      if (!cycle.hasMore && (snapshot.count === 0 || snapshot.conflicts.length))
        return snapshot
    }
    assert.fail('Fixture exchange did not settle')
  }
  return { db, journal, sync }
}

test('profile and its three cloud rows round-trip with goals and history while diary stays intact', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const a = await device(api)
  const b = await device(api)
  const day = localDateKey()
  try {
    await a.db.saveProfile(profile, undefined, { mode: 'automatic' })
    await a.db.saveEntry({
      day,
      slot: 'breakfast',
      portionGrams: 100,
      food: {
        name: 'Synced oats fixture',
        per100g: {
          calories: 110,
          proteinGrams: 6,
          fatGrams: 3,
          carbohydrateGrams: 10,
        },
      },
    })
    await a.sync()
    await b.sync()
    const previous = await b.db.getSettings()
    assert.ok(previous)
    assert.deepEqual(previous.profile, profile)
    assert.deepEqual(previous, await a.db.getSettings())
    assert.deepEqual(await b.db.listDiary(day), await a.db.listDiary(day))
    await b.db.saveGoalSelection({ mode: 'custom', custom: manual }, previous)
    await b.sync()
    await a.sync()
    assert.deepEqual((await a.db.getSettings())?.plan, {
      kind: 'custom',
      nutrients: manual,
    })
    assert.deepEqual(
      (await a.db.getSettings())?.goals,
      (await b.db.getSettings())?.goals,
    )
    assert.equal((await a.db.listDiary(day)).length, 1)
    const profileWrites = cloud.batches.filter((batch) =>
      batch.some((item) => item.table === 'nutrition_profiles'),
    )
    assert.deepEqual(
      profileWrites.map((batch) => batch.map((item) => item.table)),
      Array.from({ length: 2 }, () => [
        'nutrition_profiles',
        'nutrition_targets',
        'user_preferences',
      ]),
    )
    assert.ok(profileWrites[1]?.every((item) => item.expected === '1'))
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})

test('concurrent profile edits preserve a conflict and an explicit revision-aware decision', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const a = await device(api)
  const b = await device(api)
  try {
    await a.db.saveProfile(profile)
    await a.sync()
    await b.sync()
    await a.db.saveProfile({ ...profile, heightCm: 175 })
    await b.db.saveProfile({ ...profile, heightCm: 180 })
    await a.sync()
    const status = await b.sync()
    const conflict = status.conflicts[0]
    assert.ok(conflict)
    assert.equal(conflict.remote.entity, 'settings')
    assert.equal((await b.db.getSettings())?.profile?.heightCm, 180)
    assert.equal(
      await b.journal.resolve(
        conflict.id,
        conflict.remote.revision,
        conflict.remote.id,
        'local',
      ),
      true,
    )
    await b.sync()
    await a.sync()
    assert.equal((await a.db.getSettings())?.profile?.heightCm, 180)
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})

test('weight records and catalog favorites propagate without replacing diary snapshots', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const a = await device(api)
  const b = await device(api)
  const day = shiftDay(localDateKey(), -1)
  try {
    await a.db.saveWeight({ day, weightKg: 72.25, note: 'fixture weight' })
    await a.db.saveEntry({
      day,
      slot: 'lunch',
      portionGrams: 135,
      food: {
        name: 'Catalog fixture',
        per100g: {
          calories: 120,
          proteinGrams: 10,
          fatGrams: 2,
          carbohydrateGrams: 8,
        },
      },
    })
    const [entry] = await a.db.listDiary(day)
    assert.ok(entry)
    await a.sync()
    await b.sync()
    assert.deepEqual(await b.db.listWeights(), [
      { day, weightKg: 72.25, note: 'fixture weight' },
    ])
    const product = (await b.db.listFoods()).find(
      ({ id }) => id === entry.food.id,
    )
    assert.equal(product?.name, 'Catalog fixture')
    assert.ok(product?.lastUsedAt)
    await b.db.setFavorite(entry.food.id, true)
    await b.db.deleteWeight(day)
    await b.sync()
    await a.sync()
    assert.deepEqual(await a.db.listWeights(), [])
    assert.equal(
      (await a.db.listFoods()).find(({ id }) => id === entry.food.id)?.favorite,
      true,
    )
    assert.deepEqual((await a.db.listDiary(day))[0], entry)
    await a.db.saveWeight({ day, weightKg: 72.5 })
    await a.sync()
    await b.sync()
    assert.deepEqual(await b.db.listWeights(), [{ day, weightKg: 72.5 }])
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})

test('recipe ingredients and favorites, plan parents and shopping rows round-trip between caches', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const a = await device(api)
  const b = await device(api)
  const day = localDateKey()
  const starter = starterRecipes[0]
  assert.ok(starter)
  try {
    const customId = await a.db.planner.saveRecipe({
      ...starter,
      name: { en: 'Phase 6B fixture' },
    })
    await a.db.planner.setRecipeFavorite(starter.id, true)
    await a.db.planner.setRecipeFavorite(customId, true)
    await a.db.planner.savePreferences({
      ...defaultPreferences,
      slots: ['dinner'],
      excluded: ['test exclusion'],
    })
    await a.db.planner.savePlannedMeal({
      day,
      slot: 'dinner',
      recipeId: customId,
      servings: 1.5,
    })
    await a.db.planner.addShopping([
      { name: { en: 'Fixture bread' }, amount: 150, unit: 'g' },
    ])
    // Two ordered writes for a recipe (save + favorite) may need separate passes.
    await a.sync()
    await b.sync()
    const custom = (await b.db.planner.listRecipes()).find(
      ({ id }) => id === customId,
    )
    assert.ok(custom)
    assert.equal(custom.favorite, true)
    assert.deepEqual(custom.ingredients, starter.ingredients)
    assert.deepEqual(custom.perServing, starter.perServing)
    assert.equal(
      (await b.db.planner.listRecipes()).find(({ id }) => id === starter.id)
        ?.favorite,
      true,
    )
    const [meal] = await b.db.planner.listPlan(day, day)
    const [item] = await b.db.planner.listShopping()
    assert.ok(meal && item)
    assert.equal(meal.servings, 1.5)
    assert.equal(meal.recipe.id, customId)
    assert.deepEqual((await b.db.planner.getPreferences()).excluded, [
      'test exclusion',
    ])
    await b.db.planner.saveRecipe(
      { ...custom, ingredients: custom.ingredients.slice(0, 1) },
      customId,
    )
    await b.db.planner.setRecipeFavorite(starter.id, false)
    await b.db.planner.setLocked(meal.id, true)
    await b.db.planner.checkShopping(item.id, true)
    await b.sync()
    await a.sync()
    assert.equal(
      (await a.db.planner.listRecipes()).find(({ id }) => id === customId)
        ?.ingredients.length,
      1,
    )
    assert.equal(
      (await a.db.planner.listRecipes()).find(({ id }) => id === starter.id)
        ?.favorite,
      false,
    )
    assert.equal((await a.db.planner.listPlan(day, day))[0]?.locked, true)
    assert.equal((await a.db.planner.listShopping())[0]?.checked, true)
    await a.db.planner.logPlannedMeals([meal.id])
    await a.sync()
    await b.sync()
    assert.equal((await b.db.planner.listPlan(day, day))[0]?.logged, true)
    await b.db.planner.removePlannedMeal(meal.id)
    await b.db.planner.removeShopping(item.id)
    await b.sync()
    await a.sync()
    assert.deepEqual(await a.db.planner.listPlan(day, day), [])
    assert.deepEqual(await a.db.planner.listShopping(), [])
    assert.equal((await b.db.listDiary(day))[0]?.planEntryId, meal.id)
    const touched = new Set(cloud.batches.flat().map((item) => item.table))
    for (const table of [
      'recipes',
      'recipe_ingredients',
      'recipe_favorites',
      'meal_plans',
      'planned_meals',
      'planner_preferences',
      'shopping_lists',
      'shopping_items',
      'diary_entries',
    ])
      assert.ok(touched.has(table), table)
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})

test('consented guest import preserves all local collections and does not overwrite account identities', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const guest = new IndexedDbNutritionRepository(
    'phase6b-guest-' + crypto.randomUUID(),
  )
  const accountName = 'phase6b-import-retry-' + crypto.randomUUID()
  let a = await device(api, accountName)
  const b = await device(api)
  const day = localDateKey()
  const starter = starterRecipes[0]
  assert.ok(starter)
  try {
    await guest.saveProfile(profile, undefined, {
      mode: 'custom',
      custom: manual,
    })
    await guest.saveEntry({
      day,
      slot: 'breakfast',
      portionGrams: 40,
      food: {
        name: 'Guest fixture',
        per100g: {
          calories: 115,
          proteinGrams: 4,
          carbohydrateGrams: 9,
          fatGrams: 3,
        },
      },
    })
    const recipeId = await guest.planner.saveRecipe({
      ...starter,
      name: { en: 'Guest recipe' },
    })
    await guest.planner.setRecipeFavorite(starter.id, true)
    await guest.planner.savePlannedMeal({
      day,
      slot: 'breakfast',
      recipeId,
      servings: 1,
    })
    await guest.planner.savePreferences({
      ...defaultPreferences,
      slots: ['dinner'],
    })
    await guest.planner.addShopping([
      { name: { en: 'Guest lemon' }, amount: 2, unit: 'piece' },
    ])
    const snapshot = await guest.exportData()
    assert.deepEqual(summarizeGuestData(snapshot).categories, {
      profile: 1,
      goals: 1,
      diary: 1,
      weights: 1,
      foods: 1,
      recipes: 2,
      mealPlan: 1,
      shopping: 1,
    })
    await a.sync()
    assert.deepEqual(await a.db.getProfileSetup(), {
      settings: undefined,
      needsSetup: true,
    })
    assert.equal((await a.journal.snapshot()).cloudHasData, false)
    await a.journal.deferGuestImport()
    a.db.close()
    a = await device(api, accountName)
    assert.equal((await a.journal.snapshot()).guestDeferred, true)
    const migrated = await a.journal.importGuest(
      snapshot.diary,
      signal,
      snapshot,
    )
    assert.equal(migrated.imported, 9)
    assert.equal((await a.db.getProfileSetup()).needsSetup, false)
    const again = await a.journal.importGuest(snapshot.diary, signal, snapshot)
    assert.equal(again.imported, 0)
    const [operation] = await a.journal.pending(Date.now(), 20)
    assert.ok(operation)
    await a.journal.block(operation.operationId, 'retry-limit')
    a.db.close()
    a = await device(api, accountName)
    assert.deepEqual((await a.journal.snapshot()).guestImport, {
      confirmed: 0,
      remaining: 9,
      skipped: 0,
      issues: 1,
    })
    await a.journal.retry()
    assert.ok(
      (await a.journal.pending(Date.now(), 20)).some(
        (item) => item.operationId === operation.operationId,
      ),
    )
    await a.sync()
    await b.sync()
    assert.deepEqual((await a.journal.snapshot()).guestImport, {
      confirmed: 9,
      remaining: 0,
      skipped: 0,
      issues: 0,
    })
    assert.deepEqual((await b.db.getSettings())?.plan, {
      kind: 'custom',
      nutrients: manual,
    })
    assert.deepEqual(await b.db.listWeights(), snapshot.weights)
    assert.deepEqual(await b.db.listDiary(day), snapshot.diary)
    assert.equal(
      (await b.db.planner.listPlan(day, day))[0]?.recipe.id,
      recipeId,
    )
    assert.equal(
      (await b.db.planner.listRecipes()).find(({ id }) => id === starter.id)
        ?.favorite,
      true,
    )
    assert.deepEqual(
      await b.db.planner.getPreferences(),
      snapshot.plannerPreferences,
    )
    assert.deepEqual(await b.db.planner.listShopping(), snapshot.shopping)
    assert.deepEqual(await guest.listDiary(day), snapshot.diary)
  } finally {
    await Promise.all([
      guest.deleteDatabase(),
      a.db.deleteDatabase(),
      b.db.deleteDatabase(),
    ])
  }
})

test('authenticated onboarding can commit offline before hydration and upload once after an RPC failure', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const a = await device(api)
  const b = await device(api)
  try {
    assert.deepEqual(await a.db.getProfileSetup(), {
      settings: undefined,
      needsSetup: true,
    })
    const localWrites = await Promise.allSettled([
      a.db.saveProfile(profile, null, { mode: 'automatic' }),
      a.db.saveProfile(profile, null, { mode: 'automatic' }),
    ])
    assert.equal(
      localWrites.filter(({ status }) => status === 'fulfilled').length,
      1,
    )
    const local = await a.db.getProfileSetup()
    assert.equal(local.needsSetup, false)
    assert.equal(local.settings?.goals?.history.length, 1)
    assert.equal((await a.journal.snapshot()).count, 2)
    assert.equal(cloud.batches.length, 0)

    const remote = accountCloud(scope, api)
    const error = new TypeError('Fixture network failure')
    const engine = new SyncEngine(a.journal, {
      ...remote,
      async changes() {
        throw error
      },
    })
    assert.deepEqual(await engine.run(signal), { kind: 'unavailable', error })
    assert.deepEqual(await a.db.getProfileSetup(), local)
    assert.equal((await a.journal.snapshot()).count, 2)
    await a.sync()
    await b.sync()
    assert.equal((await b.db.getProfileSetup()).needsSetup, false)
    assert.deepEqual(await b.db.getSettings(), local.settings)
    assert.equal((await a.journal.snapshot()).count, 0)
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})

test('guest goals without a profile are kept while account onboarding is still required', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const account = await device(api)
  const guest = new IndexedDbNutritionRepository(
    'guest-target-setup-' + crypto.randomUUID(),
  )
  try {
    const empty = await guest.exportData()
    assert.equal(summarizeGuestData(empty).total, 0)
    await guest.saveGoalSelection({ mode: 'custom', custom: manual })
    const snapshot = await guest.exportData()
    assert.equal(summarizeGuestData(snapshot).categories.goals, 1)
    await account.sync()
    await account.journal.importGuest(snapshot.diary, signal, snapshot)
    const setup = await account.db.getProfileSetup()
    assert.equal(setup.needsSetup, true)
    assert.equal(setup.settings?.profile, null)
    assert.equal(setup.settings?.goals?.history.length, 1)
    await account.db.saveGoalSelection(
      { mode: 'custom', custom: manual },
      setup.settings,
    )
    assert.equal((await account.db.getProfileSetup()).needsSetup, false)
    assert.deepEqual(await guest.getSettings(), snapshot.settings)
  } finally {
    await Promise.all([account.db.deleteDatabase(), guest.deleteDatabase()])
  }
})

test('HTTP account lease serializes sync, expires safely, and rejects stale checkpoints', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks')
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: undefined,
  })
  t.after(() => {
    Reflect.deleteProperty(navigator, 'locks')
    if (original) Object.defineProperty(navigator, 'locks', original)
  })
  const name = 'sync-lease-http-' + crypto.randomUUID()
  const a = new IndexedDbNutritionRepository(name, scope)
  const b = new IndexedDbNutritionRepository(name, scope)
  const first = a.diaryJournal
  const second = b.diaryJournal
  assert.ok(first && second)
  let acquired!: () => void
  const locked = new Promise<void>((resolve) => {
    acquired = resolve
  })
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  let checkStaleLease: (() => void) | undefined
  const work = first.exclusive(signal, async (check) => {
    checkStaleLease = check
    acquired()
    await hold
  })
  try {
    await Promise.race([locked, work])
    await assert.rejects(
      second.exclusive(signal, async () =>
        assert.fail('lease must be exclusive'),
      ),
      SyncLockBusy,
    )
    assert.ok(checkStaleLease)
    now += 30_001
    await second.exclusive(signal, async () => {
      assert.ok(checkStaleLease)
      assert.throws(checkStaleLease, SyncLockBusy)
      release()
      await work
      await assert.rejects(
        first.exclusive(signal, async () =>
          assert.fail('old tab must not release the new lease'),
        ),
        SyncLockBusy,
      )
      await second.applyPage({ records: [], cursor: '0', hasMore: false }, null)
    })
    await assert.rejects(
      first.applyPage({ records: [], cursor: 'old', hasMore: false }, null),
      SyncLockBusy,
    )
    assert.equal(await first.checkpoint(), '0')
  } finally {
    release()
    await work
    b.close()
    await a.deleteDatabase()
  }
})

test('shopping changes queued offline survive reopen and reach an independent cache', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const name = 'phase6b-offline-shopping-' + crypto.randomUUID()
  let a = await device(api, name)
  const b = await device(api)
  try {
    await a.sync()
    await b.sync()
    await a.db.planner.addShopping([
      { name: { en: 'Offline shopping fixture' }, amount: 3, unit: 'piece' },
    ])
    a.db.close()
    a = await device(api, name)
    assert.equal((await a.journal.snapshot()).count, 1)
    const local = await a.db.planner.listShopping()
    assert.equal(local.length, 1)
    await b.sync()
    assert.deepEqual(await b.db.planner.listShopping(), [])
    await a.sync()
    await b.sync()
    assert.deepEqual(await b.db.planner.listShopping(), local)
    assert.equal((await a.journal.snapshot()).count, 0)
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})

test('upgrade uploads a configured legacy account and lets a blank legacy device hydrate it', async () => {
  const cloud = server()
  const api = await openCloudRepository(cloud.client, owner)
  const nameA = 'legacy-configured-' + crypto.randomUUID()
  const nameB = 'legacy-blank-' + crypto.randomUUID()
  const legacyA = new IndexedDbNutritionRepository(nameA)
  const legacyB = new IndexedDbNutritionRepository(nameB)
  await legacyA.saveProfile(profile, undefined, {
    mode: 'custom',
    custom: manual,
  })
  await legacyB.saveGoalSelection({ mode: 'none' })
  legacyA.close()
  legacyB.close()
  const a = await device(api, nameA)
  const b = await device(api, nameB)
  try {
    await a.sync()
    const result = await b.sync()
    assert.equal(result.conflicts.length, 0)
    assert.deepEqual((await b.db.getSettings())?.profile, profile)
    assert.deepEqual((await b.db.getSettings())?.plan, {
      kind: 'custom',
      nutrients: manual,
    })
  } finally {
    await Promise.all([a.db.deleteDatabase(), b.db.deleteDatabase()])
  }
})
