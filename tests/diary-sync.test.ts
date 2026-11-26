import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import { SyncEngine } from '../src/services/supabase/sync-engine.ts'
import type {
  CloudRepository,
  RemoteRecord,
} from '../src/services/supabase/sync-contract.ts'
import type { DiaryEntry } from '../src/types/nutrition.ts'

const day = '2024-02-29'
const scope = { userId: crypto.randomUUID(), project: 'https://example.test' }
const input = {
  day,
  slot: 'breakfast' as const,
  portionGrams: 100,
  food: {
    name: 'Fixture oats',
    per100g: {
      calories: 100.125,
      proteinGrams: 4,
      fatGrams: 5,
      carbohydrateGrams: 10,
    },
  },
}
const signal = new AbortController().signal

function fixture(accountScope = scope) {
  const db = new IndexedDbNutritionRepository(
    'diary-sync-' + crypto.randomUUID(),
    accountScope,
  )
  assert.ok(db.diaryJournal)
  const journal = db.diaryJournal
  journal.exclusive = async (_signal, work) => work()
  journal.recordFood = async () => {}
  return { db, journal }
}

function record(entry: DiaryEntry, revision: string): RemoteRecord {
  return {
    entity: 'diary',
    id: entry.id,
    kind: 'upsert',
    value: entry,
    revision,
  }
}

test('upgrading an existing account enqueues diary records and keeps them after reopening', async () => {
  const name = 'diary-upgrade-' + crypto.randomUUID()
  const legacy = new IndexedDbNutritionRepository(name)
  await legacy.saveEntry(input)
  const [entry] = await legacy.listDiary(day)
  assert.ok(entry)
  legacy.close()
  const account = new IndexedDbNutritionRepository(name, scope)
  try {
    assert.equal(
      account.diaryJournal && (await account.diaryJournal.snapshot()).count,
      2,
    )
    assert.equal((await account.listDiary(day))[0]?.id, entry.id)
    await account.diaryJournal?.applyPage({
      records: [],
      cursor: '0',
      hasMore: false,
    })
    const [operation] =
      (await account.diaryJournal?.pending(Date.now(), 20)) ?? []
    assert.equal(operation?.id, entry.id)
    account.close()
    const reopened = new IndexedDbNutritionRepository(name, scope)
    try {
      assert.equal(
        (await reopened.diaryJournal?.pending(Date.now(), 20))?.[0]
          ?.operationId,
        operation?.operationId,
      )
    } finally {
      reopened.close()
    }
  } finally {
    await account.deleteDatabase()
  }
})

test('local diary and its operation roll back together if journaling fails', async () => {
  const { db, journal } = fixture()
  try {
    journal.record = async () => {
      throw new Error('Intentional journal failure')
    }
    await assert.rejects(db.saveEntry(input), /Intentional journal failure/)
    assert.deepEqual(await db.listDiary(day), [])
    assert.equal((await journal.snapshot()).count, 0)
  } finally {
    await db.deleteDatabase()
  }
})

test('the engine waits for bootstrap, uploads in order, rebases the next edit, and applies cloud deletion', async () => {
  const { db, journal } = fixture()
  let revision = 0
  let changes: RemoteRecord[] = []
  const remote: CloudRepository = {
    scope,
    async apply(mutation) {
      assert.equal(
        mutation.baseRevision,
        revision === 0 ? null : String(revision),
      )
      revision++
      const metadata = {
        entity: 'diary' as const,
        revision: String(revision),
        id: mutation.id,
      }
      assert.equal(mutation.entity, 'diary')
      changes.push(
        mutation.kind === 'upsert'
          ? { ...metadata, kind: 'upsert', value: mutation.value }
          : { ...metadata, kind: 'delete' },
      )
      return { kind: 'accepted', revision: String(revision) }
    },
    async changes(after) {
      if (after === null) return { records: [], cursor: '0', hasMore: true }
      const page = changes
      changes = []
      return { records: page, cursor: String(revision), hasMore: false }
    },
  }
  try {
    await db.saveEntry(input)
    const [entry] = await db.listDiary(day)
    assert.ok(entry)
    await db.saveEntry({ ...input, portionGrams: 150 }, entry.id)
    const engine = new SyncEngine(journal, remote)
    assert.deepEqual(await engine.run(signal), { kind: 'ready', hasMore: true })
    assert.equal(revision, 0)
    await engine.run(signal)
    assert.equal((await journal.snapshot()).count, 1)
    await engine.run(signal)
    assert.equal((await journal.snapshot()).count, 0)
    assert.equal((await db.listDiary(day))[0]?.portionGrams, 150)
    await journal.applyPage({
      records: [
        { entity: 'diary', id: entry.id, revision: '3', kind: 'delete' },
      ],
      cursor: '3',
      hasMore: false,
    })
    assert.deepEqual(await db.listDiary(day), [])
    await journal.applyPage({
      records: [record(entry, '2')],
      cursor: '3',
      hasMore: false,
    })
    assert.deepEqual(await db.listDiary(day), [])
  } finally {
    await db.deleteDatabase()
  }
})

test('incoming changes preserve local edits; resolutions hold the shown version and tombstones require explicit restore', async () => {
  const { db, journal } = fixture()
  try {
    await db.saveEntry(input)
    const [entry] = await db.listDiary(day)
    assert.ok(entry)
    await journal.applyPage({
      records: [record(entry, '1')],
      cursor: '1',
      hasMore: false,
    })
    await db.saveEntry({ ...input, portionGrams: 200 }, entry.id)
    await journal.applyPage({
      records: [record({ ...entry, portionGrams: 300 }, '2')],
      cursor: '2',
      hasMore: false,
    })
    assert.equal((await db.listDiary(day))[0]?.portionGrams, 200)
    assert.equal((await journal.snapshot()).conflicts[0]?.remote.revision, '2')
    await journal.applyPage({
      records: [
        { entity: 'diary', id: entry.id, kind: 'delete', revision: '3' },
      ],
      cursor: '3',
      hasMore: false,
    })
    assert.equal(await journal.resolve(entry.id, '2', entry.id, 'cloud'), false)
    assert.equal(await journal.resolve(entry.id, '3', entry.id, 'local'), true)
    const [pending] = await journal.pending(Date.now(), 10)
    assert.equal(pending?.restore, true)
    assert.equal(pending?.baseRevision, '3')
    assert.equal((await db.listDiary(day))[0]?.portionGrams, 200)
  } finally {
    await db.deleteDatabase()
  }
})

test('a failed remote page leaves the cursor and its earlier writes unchanged', async () => {
  const { db, journal } = fixture()
  try {
    const other: DiaryEntry = {
      id: crypto.randomUUID(),
      day,
      slot: 'lunch',
      food: { ...input.food, id: 'fixture', source: 'custom' },
      portionGrams: 100,
    }
    await assert.rejects(
      journal.applyPage({
        records: [
          record(other, '1'),
          {
            entity: 'preferences',
            id: 'device-only',
            kind: 'delete',
            revision: '2',
          },
        ],
        cursor: '2',
        hasMore: false,
      }),
      /Unexpected sync entity/,
    )
    assert.equal(await journal.checkpoint(), null)
    assert.deepEqual(await db.listDiary(day), [])
  } finally {
    await db.deleteDatabase()
  }
})

test('guest import is explicit, abortable, repeatable, and does not queue data for another account', async () => {
  const guest = new IndexedDbNutritionRepository(
    'diary-guest-' + crypto.randomUUID(),
  )
  const { db, journal } = fixture()
  const other = fixture({ ...scope, userId: crypto.randomUUID() })
  try {
    assert.equal(guest.diaryJournal, undefined)
    await guest.saveEntry(input)
    const entries = await guest.listDiary(day)
    assert.equal((await journal.snapshot()).count, 0)
    await assert.rejects(
      journal.importGuest(entries, signal),
      /Initial download/,
    )
    await journal.applyPage({ records: [], cursor: '0', hasMore: false })
    await assert.rejects(journal.importGuest(entries, AbortSignal.abort()))
    assert.deepEqual(await db.listDiary(day), [])
    assert.deepEqual(await journal.importGuest(entries, signal), {
      imported: 1,
      skipped: 0,
    })
    assert.deepEqual(await journal.importGuest(entries, signal), {
      imported: 0,
      skipped: 1,
    })
    assert.deepEqual(await guest.listDiary(day), entries)
    assert.equal((await journal.snapshot()).count, 1)
    assert.equal((await other.journal.snapshot()).count, 0)
  } finally {
    await Promise.all([
      guest.deleteDatabase(),
      db.deleteDatabase(),
      other.db.deleteDatabase(),
    ])
  }
})

test('two separate offline caches converge through the same versioned diary feed', async () => {
  const desktop = fixture()
  const phone = fixture()
  const feed: RemoteRecord[] = []
  const remote: CloudRepository = {
    scope,
    async apply(mutation) {
      const revision = String(feed.length + 1)
      const current = [...feed].reverse().find((row) => row.id === mutation.id)
      if (current && mutation.baseRevision !== current.revision)
        return { kind: 'conflict', remote: current }
      assert.equal(mutation.entity, 'diary')
      const head = { entity: 'diary' as const, id: mutation.id, revision }
      feed.push(
        mutation.kind === 'upsert'
          ? { ...head, kind: 'upsert', value: mutation.value }
          : { ...head, kind: 'delete' },
      )
      return { kind: 'accepted', revision }
    },
    async changes(after) {
      if (after === null) return { records: [], cursor: '0', hasMore: true }
      return {
        records: feed.slice(Number(after)),
        cursor: String(feed.length),
        hasMore: false,
      }
    },
  }
  async function drain(engine: SyncEngine) {
    for (let attempt = 0; attempt < 15; attempt++) {
      const cycle = await engine.run(signal)
      assert.equal(cycle.kind, 'ready')
      if (!cycle.hasMore) return
    }
    assert.fail('Diary did not complete its simulated exchange')
  }

  try {
    const send = new SyncEngine(desktop.journal, remote)
    const receive = new SyncEngine(phone.journal, remote)
    await desktop.db.saveEntry(input)
    await drain(send)
    await drain(receive)
    const [entry] = await phone.db.listDiary(day)
    assert.ok(entry)
    assert.equal(
      (await phone.db.listFoods()).some(({ id }) => id === entry.food.id),
      false,
    )
    await desktop.db.saveEntry({ ...input, portionGrams: 150 }, entry.id)
    await phone.db.saveEntry(
      { ...input, portionGrams: 175, food: { foodId: entry.food.id } },
      entry.id,
    )
    await drain(send)
    await drain(receive)
    assert.equal((await phone.db.listDiary(day))[0]?.portionGrams, 175)
    assert.equal(
      (await phone.journal.snapshot()).conflicts[0]?.remote.revision,
      '2',
    )
    assert.equal(
      await phone.journal.resolve(entry.id, '2', entry.id, 'local'),
      true,
    )
    await drain(receive)
    await drain(send)
    assert.equal((await desktop.db.listDiary(day))[0]?.portionGrams, 175)
    assert.deepEqual((await desktop.db.listDiary(day))[0]?.food, entry.food)
    await desktop.db.deleteEntry(entry.id)
    await drain(send)
    await drain(receive)
    assert.deepEqual(await phone.db.listDiary(day), [])
    assert.equal((await phone.journal.snapshot()).count, 0)
  } finally {
    await Promise.all([desktop.db.deleteDatabase(), phone.db.deleteDatabase()])
  }
})
