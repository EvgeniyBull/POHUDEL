import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { DiarySyncContext } from './diary-sync-context'
import type { DiarySyncState } from './diary-sync-context'
import type {
  DiaryJournal,
  DiarySyncSnapshot,
} from '../services/storage/diary-journal'
import { nutritionRepository } from '../services/storage/indexeddb'
import { supabase } from '../services/supabase/client'
import { retryDelay, SyncEngine } from '../services/supabase/sync-engine'
import { CloudError } from '../services/supabase/cloud-errors'
import {
  foregroundInterval,
  observeSyncLifecycle,
  SyncLockBusy,
} from '../services/supabase/sync-browser'
import { summarizeGuestData } from '../services/storage/guest-data'
import type { GuestSummary } from '../services/storage/guest-data'

type Status = DiarySyncState['mode']

export function DiarySyncProvider({
  journal,
  verified,
  children,
}: {
  journal: DiaryJournal
  verified: boolean
  children: ReactNode
}) {
  const [snapshot, setSnapshot] = useState<DiarySyncSnapshot>()
  const [guestSummary, setGuestSummary] = useState<GuestSummary>()
  const [guestReadError, setGuestReadError] = useState(false)
  const [guestAttempt, setGuestAttempt] = useState(0)
  const [mode, setMode] = useState<Status>('connecting')
  const actions = useRef<{ signal: AbortSignal; wake: () => void } | null>(null)

  useEffect(
    () =>
      nutritionRepository.observe(
        () => nutritionRepository.exportData(),
        (guest) => {
          setGuestReadError(false)
          setGuestSummary(summarizeGuestData(guest))
        },
        () => setGuestReadError(true),
      ),
    [guestAttempt],
  )

  useEffect(() => {
    const client = supabase
    const lifetime = new AbortController()
    const { signal } = lifetime
    let timeout: ReturnType<typeof setTimeout> | undefined
    let scheduledAt = Infinity
    let latest: DiarySyncSnapshot | undefined
    let engine: SyncEngine | undefined
    let running = false
    let wakeQueued = false
    let failures = 0
    let delayedUntil = 0
    let forceNext = false

    function schedule(delay: number) {
      if (signal.aborted || !verified || document.visibilityState !== 'visible')
        return
      const target = Math.max(Date.now() + delay, delayedUntil)
      if (target >= scheduledAt) return
      clearTimeout(timeout)
      scheduledAt = target
      timeout = setTimeout(
        () => {
          scheduledAt = Infinity
          void sync()
        },
        Math.max(0, target - Date.now()),
      )
    }

    function schedulePending() {
      if (!latest?.initialized) schedule(120)
      else if (latest.retryAt !== undefined)
        schedule(Math.max(180, latest.retryAt - Date.now()))
    }

    function retryLater() {
      // Bound automatic retries across repeated connection failures. Foreground, network restoration,
      // and an explicit retry can start a fresh attempt.
      failures++
      if (failures <= 6) {
        delayedUntil = Date.now() + retryDelay(failures, Math.random())
        schedule(0)
      } else {
        delayedUntil = Date.now() + foregroundInterval
        schedule(0)
      }
    }

    async function sync() {
      if (signal.aborted) return
      if (running) {
        wakeQueued = true
        return
      }
      if (document.visibilityState !== 'visible') return
      if (!navigator.onLine) {
        setMode('offline')
        return
      }
      if (!verified || !client) {
        setMode('session')
        return
      }
      const now = Date.now()
      if (now < delayedUntil) {
        schedule(0)
        return
      }
      if (
        !forceNext &&
        latest?.lastSuccess !== undefined &&
        latest.initialized &&
        now - latest.lastSuccess < 2500 &&
        (latest.retryAt ?? Infinity) > now
      ) {
        setMode('ready')
        schedulePending()
        return
      }
      forceNext = false
      running = true
      setMode('running')
      const cycle = new AbortController()
      const abort = () => cycle.abort()
      signal.addEventListener('abort', abort, { once: true })
      const deadline = setTimeout(abort, 20_000)
      try {
        if (!engine) {
          const [{ openCloudRepository }, { accountCloud }] = await Promise.all(
            [
              import('../services/supabase/cloud-repository'),
              import('../services/supabase/account-sync-cloud'),
            ],
          )
          cycle.signal.throwIfAborted()
          const remote = await openCloudRepository(client, journal.scope.userId)
          cycle.signal.throwIfAborted()
          engine = new SyncEngine(journal, accountCloud(journal.scope, remote))
        }
        const result = await engine.run(cycle.signal)
        if (signal.aborted) return
        if (result.kind === 'ready') {
          failures = 0
          delayedUntil = 0
          if (result.hasMore) schedule(0)
          else {
            await journal.markSuccess()
            if (!signal.aborted) setMode(navigator.onLine ? 'ready' : 'offline')
          }
        } else if (result.kind === 'session') {
          engine = undefined
          setMode('session')
        } else {
          if (result.kind === 'unavailable') throw result.error
          setMode(navigator.onLine ? 'error' : 'offline')
          retryLater()
        }
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof SyncLockBusy) {
          setMode(latest?.lastSuccess ? 'ready' : 'connecting')
          schedule(2500)
          return
        }
        if (
          error instanceof CloudError &&
          error.kind.startsWith('authentication')
        )
          setMode('session')
        else {
          setMode(navigator.onLine ? 'error' : 'offline')
          if (!(error instanceof CloudError) || error.retryable) retryLater()
        }
      } finally {
        clearTimeout(deadline)
        signal.removeEventListener('abort', abort)
        running = false
        if (wakeQueued && !signal.aborted) {
          wakeQueued = false
          schedule(180)
        }
      }
    }

    const pause = () => {
      clearTimeout(timeout)
      scheduledAt = Infinity
    }
    const wake = (reason: 'foreground' | 'periodic' | 'network' | 'manual') => {
      if (reason === 'manual' || reason === 'network') {
        failures = 0
        delayedUntil = 0
        forceNext = true
      }
      if (!navigator.onLine) {
        pause()
        setMode('offline')
      } else if (!verified) setMode('session')
      else {
        if (running && !forceNext) return
        if (reason !== 'periodic') pause()
        schedule(0)
      }
    }
    const observe = journal.observe(
      (next) => {
        const changed =
          latest?.count !== next.count ||
          latest?.retryAt !== next.retryAt ||
          latest?.initialized !== next.initialized
        latest = next
        setSnapshot(next)
        if (changed && !running) schedulePending()
        if (changed && running && next.retryAt !== undefined) schedulePending()
      },
      () => setMode('error'),
    )
    actions.current = { signal, wake: () => wake('manual') }
    const stopLifecycle = observeSyncLifecycle(document, window, wake, pause)
    return () => {
      actions.current = null
      lifetime.abort()
      pause()
      stopLifecycle()
      observe()
    }
  }, [journal, verified])

  return (
    <DiarySyncContext.Provider
      value={{
        journal,
        snapshot,
        guestCount: guestSummary?.total,
        guestSummary,
        guestReadError,
        retryGuestData() {
          setGuestReadError(false)
          setGuestAttempt((attempt) => attempt + 1)
        },
        mode,
        async retry() {
          const operation = actions.current
          if (!operation) return
          await journal.retry()
          if (!operation.signal.aborted) operation.wake()
        },
        async importGuest() {
          const operation = actions.current
          if (!operation || !verified || !snapshot?.lastSuccess)
            throw new Error('Account is not ready')
          const guest = await nutritionRepository.exportData()
          operation.signal.throwIfAborted()
          return journal.importGuest(guest.diary, operation.signal, guest)
        },
      }}
    >
      {children}
    </DiarySyncContext.Provider>
  )
}
