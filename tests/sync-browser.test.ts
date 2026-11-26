import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  foregroundInterval,
  observeSyncLifecycle,
  SyncLockBusy,
  withSyncLock,
} from '../src/services/supabase/sync-browser.ts'

function browserFixture() {
  const page = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
  })
  const window = new EventTarget()
  let time = 0
  let unique = 0
  const timers = new Map<number, { when: number; callback: () => void }>()
  const host = Object.assign(window, {
    setTimeout(callback: TimerHandler, delay = 0) {
      if (typeof callback !== 'function') throw new Error('Expected a callback')
      const id = ++unique
      timers.set(id, { when: time + delay, callback: () => callback() })
      return id
    },
    clearTimeout(id?: number) {
      if (id !== undefined) timers.delete(id)
    },
  })
  function advance(ms: number) {
    time += ms
    for (const [id, item] of [...timers]) {
      if (item.when <= time && timers.delete(id)) item.callback()
    }
  }
  return { page, host, advance, now: () => time }
}

test('focus and pageshow recover a visible tab and coalesce with visibility events', () => {
  const browser = browserFixture()
  const seen: string[] = []
  const stop = observeSyncLifecycle(
    browser.page,
    browser.host,
    (reason) => seen.push(reason),
    () => seen.push('paused'),
    browser.now,
  )
  browser.advance(0)
  browser.host.dispatchEvent(new Event('focus'))
  browser.host.dispatchEvent(new Event('pageshow'))
  assert.deepEqual(seen, ['foreground'])
  browser.advance(3000)
  browser.host.dispatchEvent(new Event('focus'))
  browser.page.dispatchEvent(new Event('visibilitychange'))
  browser.host.dispatchEvent(new Event('pageshow'))
  assert.deepEqual(seen, ['foreground', 'foreground'])
  browser.page.visibilityState = 'hidden'
  browser.page.dispatchEvent(new Event('visibilitychange'))
  browser.advance(4 * foregroundInterval)
  assert.deepEqual(seen, ['foreground', 'foreground', 'paused'])
  browser.page.visibilityState = 'visible'
  browser.host.dispatchEvent(new Event('pageshow'))
  browser.page.dispatchEvent(new Event('visibilitychange'))
  browser.advance(foregroundInterval)
  assert.deepEqual(seen, [
    'foreground',
    'foreground',
    'paused',
    'foreground',
    'periodic',
  ])
  stop()
  browser.host.dispatchEvent(new Event('focus'))
  browser.advance(2 * foregroundInterval)
  assert.equal(seen.length, 5)
})

test('reconnect wakes a visible tab and a hidden tab catches up only on return', () => {
  const browser = browserFixture()
  const seen: string[] = []
  const stop = observeSyncLifecycle(
    browser.page,
    browser.host,
    (reason) => seen.push(reason),
    () => {},
    browser.now,
  )
  browser.advance(0)
  browser.host.dispatchEvent(new Event('offline'))
  browser.host.dispatchEvent(new Event('online'))
  browser.page.visibilityState = 'hidden'
  browser.page.dispatchEvent(new Event('visibilitychange'))
  browser.host.dispatchEvent(new Event('online'))
  assert.deepEqual(seen, ['foreground', 'network', 'network'])
  browser.page.visibilityState = 'visible'
  browser.page.dispatchEvent(new Event('visibilitychange'))
  assert.equal(seen.at(-1), 'foreground')
  stop()
})

test('a delayed tab holds one lock; competing tab skips remote I/O and can retry', async () => {
  let locked = false
  const lock = { name: 'account', mode: 'exclusive' as const }
  const manager = {
    async request<T>(
      name: string,
      options: { ifAvailable: true },
      callback: (value: Lock | null) => Promise<T>,
    ) {
      assert.equal(name, lock.name)
      assert.equal(options.ifAvailable, true)
      if (locked) return callback(null)
      locked = true
      try {
        return await callback(lock)
      } finally {
        locked = false
      }
    },
  }
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const signal = new AbortController().signal
  let calls = 0
  const first = withSyncLock(manager, lock.name, signal, async () => {
    calls++
    await pending
    return 'first'
  })
  await assert.rejects(
    withSyncLock(manager, lock.name, signal, async () => ++calls),
    SyncLockBusy,
  )
  await assert.rejects(
    withSyncLock(manager, lock.name, AbortSignal.abort(), async () => ++calls),
  )
  assert.equal(calls, 1)
  release()
  assert.equal(await first, 'first')
  assert.equal(
    await withSyncLock(manager, lock.name, signal, async () => ++calls),
    2,
  )
})
