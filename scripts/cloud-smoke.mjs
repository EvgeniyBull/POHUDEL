// Writes only newly created throwaway fixtures. Rows remain as test tombstones.
import assert from 'node:assert/strict'
import console from 'node:console'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { createClient } from '@supabase/supabase-js'
import { publicSupabaseConfig } from '../src/services/supabase/client.ts'
import { CloudError } from '../src/services/supabase/cloud-errors.ts'
import { openCloudRepository } from '../src/services/supabase/cloud-repository.ts'

const config = publicSupabaseConfig(
  process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
)
const users = ['A', 'B'].map((label) => ({
  email: process.env['POHUDEL_TEST_' + label + '_EMAIL'],
  password: process.env['POHUDEL_TEST_' + label + '_PASSWORD'],
  id: process.env['POHUDEL_TEST_' + label + '_ID'],
}))
const permittedOrigin = process.env.POHUDEL_TEST_PROJECT_ORIGIN
let stage = 'configuration'
try {
  if (
    !config ||
    permittedOrigin !== config.url ||
    process.env.POHUDEL_TEST_DISPOSABLE_ONLY !== 'yes' ||
    users.some(({ email, password, id }) => !email || !password || !id) ||
    users[0].email === users[1].email ||
    users[0].id === users[1].id
  ) {
    console.error(
      'Missing or inconsistent disposable-account configuration. No requests sent.',
    )
    process.exitCode = 2
  } else {
    stage = 'sign-in'
    const clients = await Promise.all(
      users.map(async ({ email, password, id }) => {
        const client = createClient(config.url, config.key, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        })
        const { data, error } = await client.auth.signInWithPassword({
          email,
          password,
        })
        assert.ok(
          !error && data.user && !data.user.is_anonymous && data.user.id === id,
        )
        return client
      }),
    )
    const a = await openCloudRepository(clients[0], users[0].id)
    const b = await openCloudRepository(clients[1], users[1].id)
    const foodA = a.collection('food_records')
    const foodB = b.collection('food_records')
    const fixtureId = 'phase6a-' + randomUUID()
    const key = { id: fixtureId }
    stage = 'owner CRUD'
    const created = await foodA.create(key, {
      name: 'POHUDEL Phase 6A disposable fixture',
      source: 'custom',
      calories_per_100g: 100.125,
      protein_grams_per_100g: 4,
      carbohydrate_grams_per_100g: 8,
      fat_grams_per_100g: 3,
    })
    assert.equal((await foodA.get(key)).calories_per_100g, 100.125)
    const updated = await foodA.update(
      key,
      { favorite: true },
      created.revision,
    )
    await assert.rejects(
      foodA.update(key, { favorite: false }, created.revision),
      (issue) =>
        issue instanceof CloudError &&
        issue.kind === 'conflict' &&
        issue.actualRevision === updated.revision,
    )
    stage = 'authenticated account isolation'
    assert.equal(await foodB.get(key), null)
    const invisible = (issue) =>
      issue instanceof CloudError && issue.kind === 'not-found'
    await assert.rejects(
      foodB.update(key, { favorite: false }, updated.revision),
      invisible,
    )
    await assert.rejects(foodB.remove(key, updated.revision), invisible)
    const spoof = await clients[1].rpc('pohudel_cloud_read', {
      expected_owner: users[0].id,
      relation: 'food_records',
      lookup: key,
    })
    assert.equal(spoof.status, 403)
    stage = 'foreign key and atomic rollback'
    const invalidDiaryId = randomUUID()
    await assert.rejects(
      b.batch([
        {
          table: 'shopping_lists',
          action: 'create',
          key: { list_key: fixtureId },
          fields: {},
        },
        {
          table: 'diary_entries',
          action: 'create',
          key: { id: invalidDiaryId },
          fields: {
            day: '2024-02-29',
            slot: 'breakfast',
            portion_grams: 100,
            food_id: fixtureId,
            food_snapshot: {},
          },
        },
      ]),
      (issue) => issue instanceof CloudError && issue.kind === 'foreign-key',
    )
    assert.equal(
      await b.collection('shopping_lists').get({ list_key: fixtureId }),
      null,
    )
    assert.equal((await foodA.get(key)).favorite, true)
    stage = 'soft delete and cursor'
    const removed = await foodA.remove(key, updated.revision)
    assert.ok(removed.deleted_at)
    assert.equal(await foodA.get(key), null)
    assert.ok(
      (await foodA.changes(updated.change_seq)).items.some(
        ({ id, deleted_at }) => id === key.id && deleted_at,
      ),
    )
    console.log(
      'PASS: live disposable-account CRUD, revision conflict, RLS, rollback and tombstone.',
    )
  }
} catch (issue) {
  console.error(
    'FAIL at ' +
      stage +
      (issue instanceof CloudError ? ': ' + issue.kind : '') +
      '. Test records may remain under the disposable account.',
  )
  process.exitCode = 1
}
