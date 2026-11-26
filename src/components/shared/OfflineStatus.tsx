import { useSyncExternalStore } from 'react'
import { useLocale } from '../../i18n/useLocale'

function subscribe(notify: () => void) {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
  window.addEventListener('pageshow', notify)
  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
    window.removeEventListener('pageshow', notify)
  }
}

export function OfflineStatus() {
  const { t } = useLocale()
  const online = useSyncExternalStore(subscribe, () => navigator.onLine)
  return online ? null : (
    <p className="offline-status" role="status">
      {t('pwa.offlineLocal')}
    </p>
  )
}
