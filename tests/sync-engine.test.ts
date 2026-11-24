import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SyncEngine } from '../src/services/supabase/sync-engine.ts'
import type {
  CloudRepository,
  PendingMutation,
  SyncJournal,
} from '../src/services/supabase/sync-contract.ts'

const scope = { project: 'test', userId: 'account' }
const pending: PendingMutation = {
  operationId: 'operation',
  entity: 'weight',
  id: '2026-11-24',
  baseRevision: '1',
  createdAt: 1000,
  attempts: 0,
  retryAt: 0,
  kind: 'upsert',
  value: { day: '2026-11-24', weightKg: 75 },
}

function journal(events: unknown[]): SyncJournal {
  return {
    scope,
    exclusive: async (_signal, work) => work(),
    pending: async () => [pending],
    confirm: async (id, revision) => {
      events.push(['confirm', id, revision])
    },
    postpone: async (id, attempts, retryAt) => {
      events.push(['retry', id, attempts, retryAt])
    },
    block: async (id, reason) => {
      events.push(['blocked', id, reason])
    },
    preserveConflict: async (id, remote) => {
      events.push(['conflict', id, remote])
    },
    checkpoint: async () => 'cursor1',
    applyPage: async (page) => {
      events.push(['download', page])
    },
  }
}

const remote: CloudRepository = {
  scope,
  apply: async () => ({ kind: 'accepted', revision: '2' }),
  changes: async () => ({
    cursor: 'cursor2',
    hasMore: false,
    records: [
      { kind: 'delete', entity: 'weight', id: '2026-11-23', revision: '3' },
    ],
  }),
}

test('cycle is single-flight, confirms exactly one operation and forwards a tombstone and cursor', async () => {
  const events: unknown[] = []
  const engine = new SyncEngine(journal(events), remote)
  const { signal } = new AbortController()
  const first = engine.run(signal)
  assert.equal(engine.run(signal), first)
  assert.deepEqual(await first, { kind: 'ready', hasMore: false })
  assert.deepEqual(events, [
    ['confirm', 'operation', '2'],
    ['download', await remote.changes('cursor1', 50, signal)],
  ])
})

test('temporary failures are postponed and conflicts preserve the remote version', async () => {
  const { signal } = new AbortController()
  const events: unknown[] = []
  const local = journal(events)
  const transient = new SyncEngine(
    local,
    {
      ...remote,
      apply: async () => ({ kind: 'failed', reason: 'temporary' }),
    },
    () => 10_000,
    () => 0.5,
  )
  await transient.run(signal)
  assert.deepEqual(events[0], ['retry', 'operation', 1, 10750])
  const version = {
    kind: 'delete',
    entity: 'weight',
    id: pending.id,
    revision: '4',
  } as const
  await new SyncEngine(local, {
    ...remote,
    apply: async () => ({ kind: 'conflict', remote: version }),
  }).run(signal)
  assert.deepEqual(events[2], ['conflict', 'operation', version])
})

test('expired sessions and logout during a response leave writes unacknowledged', async () => {
  const events: unknown[] = []
  const local = journal(events)
  const controller = new AbortController()
  const expired = new SyncEngine(local, {
    ...remote,
    apply: async () => ({ kind: 'failed', reason: 'session' }),
  })
  assert.deepEqual(await expired.run(controller.signal), { kind: 'session' })
  const logout = new SyncEngine(local, {
    ...remote,
    apply: async () => {
      controller.abort()
      return { kind: 'accepted', revision: '2' }
    },
  })
  assert.deepEqual(await logout.run(controller.signal), { kind: 'cancelled' })
  assert.deepEqual(events, [])
  assert.throws(
    () =>
      new SyncEngine(local, {
        ...remote,
        scope: { ...scope, userId: 'other' },
      }),
  )
})
