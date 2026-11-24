import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import {
  mapCloudProfile,
  readCloudProfile,
} from '../src/services/supabase/cloud-profile.ts'
import type { Database } from '../src/services/supabase/database.types.ts'

const owner = '00000000-0000-4000-8000-000000000001'
const date = '2026-11-24T12:00:00Z'
const metadata = {
  owner_id: owner,
  created_at: date,
  updated_at: date,
  revision: 1,
  deleted_at: null,
}
const target = {
  ...metadata,
  kind: 'calculated',
  reason: null,
  bmr: 1400,
  tdee: 2000,
  calories: 1963,
  protein_grams: 120,
  fat_grams: 67,
  carbohydrate_grams: 220,
  rate_limited: true,
}
const row = {
  ...metadata,
  sex: 'female',
  age: 35,
  height_cm: 173,
  weight_kg: 67,
  activity: 'light',
  goal: 'maintenance',
  weekly_rate_kg: 0,
  target_preference: 'standard',
  target,
}

test('maps the exact cloud target and rejects wrong owners, tombstones and malformed rows', () => {
  const mapped = mapCloudProfile(row, owner)
  assert.equal(mapped.profile.weightKg, 67)
  assert.equal(mapped.plan.kind, 'calculated')
  assert.equal(mapped.plan.nutrients.calories, 1963)
  assert.equal(mapped.plan.rateLimited, true)
  assert.throws(() => mapCloudProfile(row, 'another-owner'))
  assert.throws(() =>
    mapCloudProfile(
      { ...row, target: { ...target, owner_id: 'another-owner' } },
      owner,
    ),
  )
  assert.throws(() => mapCloudProfile({ ...row, deleted_at: date }, owner))
  assert.throws(() => mapCloudProfile({ ...row, target: null }, owner))
  assert.throws(() => mapCloudProfile({ ...row, goal: 'unknown' }, owner))
  assert.throws(() =>
    mapCloudProfile({ ...row, target: { ...target, bmr: 0 } }, owner),
  )
})

test('read adapter scopes one joined GET to the account and aborts cancelled work', async () => {
  let requests = 0
  const client = createClient<Database>(
    'https://test.supabase.co',
    'sb_publishable_test',
    {
      auth: {
        persistSession: false,
        detectSessionInUrl: false,
        autoRefreshToken: false,
      },
      global: {
        fetch: async (input, init) => {
          requests++
          const url = new URL(String(input))
          assert.equal(init?.method, 'GET')
          assert.equal(url.pathname, '/rest/v1/nutrition_profiles')
          assert.equal(url.searchParams.get('owner_id'), `eq.${owner}`)
          assert.equal(url.searchParams.get('deleted_at'), 'is.null')
          assert.match(
            url.searchParams.get('select') ?? '',
            /target:nutrition_targets!nutrition_targets_owner_id_fkey1/,
          )
          return Response.json([row])
        },
      },
    },
  )
  const controller = new AbortController()
  assert.deepEqual(
    await readCloudProfile(client, owner, controller.signal),
    mapCloudProfile(row, owner),
  )
  controller.abort()
  await assert.rejects(() => readCloudProfile(client, owner, controller.signal))
  assert.equal(requests, 1)
})

test('first cloud restore keeps an existing account profile and leaves guest settings intact', async () => {
  const guest = new IndexedDbNutritionRepository(
    `test-guest-${crypto.randomUUID()}`,
  )
  const account = IndexedDbNutritionRepository.forAccount(
    owner,
    `https://${crypto.randomUUID()}.supabase.co`,
  )
  const cloud = mapCloudProfile(row, owner)
  try {
    await guest.saveProfile({ ...cloud.profile, weightKg: 70 })
    assert.equal(await account.restoreSettings(cloud), true)
    assert.equal(
      await account.restoreSettings({
        ...cloud,
        profile: { ...cloud.profile, weightKg: 73 },
      }),
      false,
    )
    assert.deepEqual(await account.getSettings(), cloud)
    assert.equal((await guest.getSettings())?.profile?.weightKg, 70)
    assert.equal((await account.listWeights()).length, 0)
  } finally {
    await Promise.all([guest.deleteDatabase(), account.deleteDatabase()])
  }
})
