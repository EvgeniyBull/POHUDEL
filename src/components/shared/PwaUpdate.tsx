import { useLocale } from '../../i18n/useLocale'
import { useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

export function PwaUpdate() {
  const { t } = useLocale()
  const [message, setMessage] = useState('')
  const [updating, setUpdating] = useState(false)
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      setMessage('pwa.register')
    },
  })

  async function update() {
    setUpdating(true)
    setMessage('')
    try {
      await updateServiceWorker(true)
    } catch {
      setMessage('pwa.update')
    } finally {
      setUpdating(false)
    }
  }

  if (!needRefresh && !message) return null

  return (
    <div className="update-banner">
      <p role="status">{t(message || 'pwa.ready')}</p>
      {needRefresh && (
        <button
          type="button"
          className="action"
          onClick={() => void update()}
          disabled={updating}
        >
          {t('common.reload')}
        </button>
      )}
      <button
        type="button"
        className="action action-secondary"
        onClick={() => {
          setNeedRefresh(false)
          setMessage('')
        }}
      >
        {t('common.dismiss')}
      </button>
    </div>
  )
}
