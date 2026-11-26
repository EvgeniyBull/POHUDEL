import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AuthSessionMissingError, createClient } from '@supabase/supabase-js'
import type { User } from '@supabase/supabase-js'
import {
  CloudError,
  cloudError,
} from '../src/services/supabase/cloud-errors.ts'
import {
  diaryFields,
  goalFields,
  readDiary,
  readGoalConfiguration,
  readWeight,
} from '../src/services/supabase/cloud-mappers.ts'
import { openCloudRepository } from '../src/services/supabase/cloud-repository.ts'
import {
  cloudTransactions,
  mapSettings,
} from '../src/services/supabase/cloud-transactions.ts'
import { isCloudRow } from '../src/services/supabase/cloud-rows.ts'
import { cloudDiary } from '../src/services/supabase/diary-sync-cloud.ts'
import type { Database } from '../src/services/supabase/database.types.ts'

const owner = '00000000-0000-4000-8000-0000000000a1'
const other = '00000000-0000-4000-8000-0000000000b1'
const ts = '2026-11-24T12:00:00Z'
const weight = {
  owner_id: owner,
  day: '2024-02-29',
  weight_kg: 66.125,
  note: null,
  created_at: ts,
  updated_at: ts,
  deleted_at: null,
  change_seq: '9007199254740993',
  revision: '1',
}
const diaryId = '10000000-0000-4000-8000-000000000001'

test('diary upload reconciles an already committed stable ID and reports differing snapshots', async () => {
  const entry = {
    id: diaryId,
    day: weight.day,
    slot: 'breakfast' as const,
    portionGrams: 100,
    food: {
      id: 'fixture',
      name: 'Oats',
      source: 'custom' as const,
      per100g: {
        calories: 100,
        proteinGrams: 3,
        fatGrams: 4,
        carbohydrateGrams: 9,
      },
    },
  }
  let portion = 100
  const api = await openCloudRepository(
    client((rpc, body) => {
      assert.equal(body.expected_owner, owner)
      if (rpc.endsWith('_write')) {
        return Response.json(
          { code: '23505', message: 'existing identifier' },
          { status: 409 },
        )
      }
      assert.deepEqual(body.lookup, { id: entry.id })
      return Response.json([
        {
          ...weight,
          ...diaryFields(entry),
          id: diaryId,
          portion_grams: portion,
          change_seq: '3',
          revision: '2',
        },
      ])
    }),
    owner,
  )
  const transport = cloudDiary(
    { project: 'https://example.test', userId: owner },
    api,
  )
  const mutation = {
    entity: 'diary' as const,
    kind: 'upsert' as const,
    id: entry.id,
    value: entry,
    operationId: 'fixture',
    createdAt: 0,
    baseRevision: null,
  }
  const signal = new AbortController().signal
  assert.deepEqual(await transport.apply(mutation, signal), {
    kind: 'accepted',
    revision: '2',
  })
  portion = 200
  const conflict = await transport.apply(mutation, signal)
  assert.equal(conflict.kind, 'conflict')
  if (
    conflict.kind === 'conflict' &&
    conflict.remote.entity === 'diary' &&
    conflict.remote.kind === 'upsert'
  ) {
    assert.equal(conflict.remote.value.portionGrams, 200)
  } else assert.fail('Expected the cloud diary snapshot')
})

type Handler = (
  rpc: string,
  body: Record<string, unknown>,
) => Response | Promise<Response>
function client(
  handler: Handler,
  id: string | null = owner,
  anonymous = false,
) {
  const instance = createClient<Database>(
    'https://example.test',
    'sb_publishable_test',
    {
      auth: {
        persistSession: false,
        detectSessionInUrl: false,
        autoRefreshToken: false,
      },
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input))
          return handler(url.pathname, JSON.parse(String(init?.body)))
        },
      },
    },
  )
  const user: User | null = id
    ? {
        id,
        aud: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: ts,
        is_anonymous: anonymous,
      }
    : null
  instance.auth.getUser = async () =>
    user
      ? { data: { user }, error: null }
      : { data: { user: null }, error: new AuthSessionMissingError() }
  return instance
}

function assertKind(kind: CloudError['kind']) {
  return (error: unknown) => error instanceof CloudError && error.kind === kind
}

test('repository opens only for its verified permanent account', async () => {
  const unexpected = () => assert.fail('Should not make a Data API request')
  await assert.rejects(
    openCloudRepository(client(unexpected, null), owner),
    assertKind('authentication-required'),
  )
  await assert.rejects(
    openCloudRepository(client(unexpected, other), owner),
    assertKind('permission'),
  )
  await assert.rejects(
    openCloudRepository(client(unexpected, owner, true), owner),
    assertKind('permission'),
  )
})

test('CRUD requests preserve stable keys and only send editable fields and expected revision', async () => {
  const tombstone = {
    ...weight,
    revision: '3',
    change_seq: '9007199254740995',
    deleted_at: ts,
  }
  const calls: unknown[] = []
  const repo = await openCloudRepository(
    client((rpc, body) => {
      assert.equal(body.expected_owner, owner)
      if (rpc.endsWith('_read')) {
        assert.deepEqual(body.lookup, { day: weight.day })
        return Response.json([tombstone])
      }
      assert.ok(rpc.endsWith('_write'))
      calls.push(body.operations)
      return Response.json([
        calls.length === 1
          ? weight
          : calls.length === 2
            ? { ...weight, revision: '2', note: 'Updated' }
            : tombstone,
      ])
    }),
    owner,
  )
  const measurements = repo.collection('weight_measurements')
  const key = { day: weight.day }
  assert.equal(
    (await measurements.create(key, { weight_kg: 66.125 })).revision,
    '1',
  )
  assert.equal(
    (await measurements.update(key, { note: 'Updated' }, '1')).revision,
    '2',
  )
  assert.equal((await measurements.remove(key, '2')).deleted_at, ts)
  assert.equal(await measurements.get(key), null)
  assert.equal(
    (await measurements.get(key, { tombstone: true }))?.revision,
    '3',
  )
  assert.deepEqual(calls, [
    [
      {
        table: 'weight_measurements',
        action: 'create',
        key,
        fields: { weight_kg: 66.125 },
      },
    ],
    [
      {
        table: 'weight_measurements',
        action: 'update',
        key,
        expected: '1',
        fields: { note: 'Updated' },
      },
    ],
    [{ table: 'weight_measurements', action: 'remove', key, expected: '2' }],
  ])
})

test('keyset pages and incremental pulls preserve bigint precision and include tombstones', async () => {
  const next = {
    ...weight,
    day: '2024-03-01',
    change_seq: '9007199254740994',
    deleted_at: ts,
  }
  const repo = await openCloudRepository(
    client((_rpc, body) => {
      assert.equal(body.page_size, 2)
      return Response.json(body.after_key ? [next] : [weight, next])
    }),
    owner,
  )
  const measurements = repo.collection('weight_measurements')
  const first = await measurements.list({
    limit: 1,
    from: weight.day,
    through: next.day,
  })
  assert.deepEqual(first.next, { day: weight.day })
  await assert.rejects(
    measurements.list({ from: '2025-02-29' }),
    assertKind('validation'),
  )
  const page = await measurements.changes('9007199254740992', { limit: 1 })
  assert.equal(page.cursor, '9007199254740993')
  assert.equal(page.hasMore, true)
  const changes = await measurements.changes('9007199254740992', { limit: 1 })
  assert.equal(changes.items[0]?.day, weight.day)
  const corrupt = await openCloudRepository(
    client(() => Response.json([{ ...weight, owner_id: other }])),
    owner,
  )
  await assert.rejects(
    corrupt.collection('weight_measurements').list(),
    assertKind('invalid-response'),
  )
})

test('error classification preserves safe diagnostics and distinguishes retries from conflicts', async () => {
  const repo = await openCloudRepository(
    client(() =>
      Response.json(
        {
          code: 'PT409',
          details: '9007199254740993',
          message: 'Private details must not be exposed',
          hint: null,
        },
        { status: 409 },
      ),
    ),
    owner,
  )
  await assert.rejects(
    repo.collection('weight_measurements').remove({ day: weight.day }, '1'),
    (error: unknown) => {
      assert.ok(error instanceof CloudError)
      assert.equal(error.kind, 'conflict')
      assert.equal(error.actualRevision, '9007199254740993')
      assert.equal(error.message, 'conflict')
      assert.equal(error.retryable, false)
      return true
    },
  )
  for (const [status, code, kind, retry] of [
    [403, '42501', 'permission', false],
    [401, 'PGRST303', 'authentication-expired', false],
    [409, '23503', 'foreign-key', false],
    [409, '23505', 'unique', false],
    [0, undefined, 'network', true],
    [429, undefined, 'rate-limit', true],
  ] as const) {
    assert.equal(cloudError(status, code).kind, kind)
    assert.equal(cloudError(status, code).retryable, retry)
  }
})

test('date-only fields, nullable values, goal history and immutable nutrition snapshots round-trip', () => {
  assert.ok(isCloudRow('weight_measurements', weight, owner))
  assert.deepEqual(readWeight(weight), { day: weight.day, weightKg: 66.125 })
  const food = {
    id: 'food',
    name: 'Oats',
    source: 'custom' as const,
    per100g: {
      calories: 100.125,
      proteinGrams: 5,
      fatGrams: 4,
      carbohydrateGrams: 3,
    },
  }
  const entry = {
    id: diaryId,
    day: weight.day,
    slot: 'breakfast' as const,
    food,
    portionGrams: 33.125,
  }
  const fields = diaryFields(entry)
  const row = {
    ...weight,
    id: diaryId,
    day: fields.day,
    slot: fields.slot,
    food_snapshot: fields.food_snapshot,
    portion_grams: fields.portion_grams,
    food_id: null,
    linked_plan_id: null,
    plan_entry_id: null,
    copied_from: null,
  }
  food.per100g.calories = 500
  assert.equal(readDiary(row).food.per100g.calories, 100.125)
  assert.equal(readDiary(row).day, '2024-02-29')
  const goals = {
    mode: 'none' as const,
    custom: { ...food.per100g, calories: 2100 },
    history: [{ from: '2024-02-29', nutrients: null }],
  }
  const value = goalFields(goals).goal_configuration
  assert.deepEqual(readGoalConfiguration(value), goals)
  assert.throws(() =>
    readGoalConfiguration({
      mode: 'none',
      history: [{ from: '2025-02-29', nutrients: null }],
    }),
  )
})

test('saving a profileless custom plan is one cloud transaction and leaves device language absent', async () => {
  const custom = {
    calories: 2100,
    proteinGrams: 101,
    fatGrams: 55,
    carbohydrateGrams: 252,
  }
  const stored = {
    owner_id: owner,
    revision: '1',
    change_seq: '1',
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
    language: null,
    goal_configuration: { mode: 'custom', custom, history: [] },
  }
  const repo = await openCloudRepository(
    client((rpc, body) => {
      if (rpc.endsWith('_settings'))
        return Response.json({
          profile: null,
          target: null,
          preferences: stored,
        })
      assert.deepEqual(body.operations, [
        {
          table: 'user_preferences',
          key: {},
          action: 'create',
          fields: { goal_configuration: stored.goal_configuration },
        },
      ])
      return Response.json([stored])
    }),
    owner,
  )
  const settings = {
    profile: null,
    plan: { kind: 'custom', nutrients: custom },
  } as const
  await cloudTransactions(repo).saveSettings(settings, {
    profile: null,
    target: null,
    preferences: null,
  })
  const restored = mapSettings(await repo.readSettings())
  assert.deepEqual(restored?.plan, settings.plan)
  assert.equal(restored?.profile, null)
})
