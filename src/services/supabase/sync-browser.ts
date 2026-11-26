type LifecycleDocument = Pick<
  Document,
  'visibilityState' | 'addEventListener' | 'removeEventListener'
>
type LifecycleWindow = Pick<
  Window,
  'addEventListener' | 'removeEventListener' | 'setTimeout' | 'clearTimeout'
>

export const foregroundInterval = 60_000
const eventWindow = 1000

export function observeSyncLifecycle(
  page: LifecycleDocument,
  host: LifecycleWindow,
  wake: (reason: 'foreground' | 'periodic' | 'network') => void,
  pause: () => void,
  now = Date.now,
) {
  let heartbeat: number | undefined
  let lastForeground = -Infinity

  const visible = () => page.visibilityState === 'visible'
  function arm() {
    if (heartbeat !== undefined || !visible()) return
    heartbeat = host.setTimeout(() => {
      heartbeat = undefined
      if (!visible()) return
      wake('periodic')
      arm()
    }, foregroundInterval)
  }
  function stopHeartbeat() {
    host.clearTimeout(heartbeat)
    heartbeat = undefined
  }
  function foreground() {
    if (!visible()) return
    const time = now()
    if (time - lastForeground >= eventWindow) {
      lastForeground = time
      wake('foreground')
      // Resume with a fresh timeout even if the earlier one was throttled while hidden.
      stopHeartbeat()
    }
    arm()
  }
  function visibility() {
    if (visible()) foreground()
    else {
      lastForeground = -Infinity
      stopHeartbeat()
      pause()
    }
  }
  function online() {
    if (visible()) wake('network')
  }
  function offline() {
    wake('network')
  }

  page.addEventListener('visibilitychange', visibility)
  host.addEventListener('focus', foreground)
  host.addEventListener('pageshow', foreground)
  host.addEventListener('online', online)
  host.addEventListener('offline', offline)
  const start = host.setTimeout(foreground, 0)
  return () => {
    host.clearTimeout(start)
    stopHeartbeat()
    page.removeEventListener('visibilitychange', visibility)
    host.removeEventListener('focus', foreground)
    host.removeEventListener('pageshow', foreground)
    host.removeEventListener('online', online)
    host.removeEventListener('offline', offline)
  }
}

export class SyncLockBusy extends Error {}

type SyncLockManager = {
  request<T>(
    name: string,
    options: { ifAvailable: true },
    callback: (lock: Lock | null) => Promise<T>,
  ): Promise<T>
}

export async function withSyncLock<T>(
  manager: SyncLockManager,
  name: string,
  signal: AbortSignal,
  work: () => Promise<T>,
) {
  signal.throwIfAborted()
  return manager.request(name, { ifAvailable: true }, async (lock) => {
    signal.throwIfAborted()
    if (!lock) throw new SyncLockBusy('Account is synchronizing in another tab')
    return work()
  })
}
