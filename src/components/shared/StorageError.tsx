import { useLocale } from '../../i18n/useLocale'
import { TriangleAlert } from 'lucide-react'
import { Card } from '../ui/Card'

export function StorageError({ retry }: { retry: () => void }) {
  const { t } = useLocale()
  return (
    <Card className="empty-state">
      <span className="tile-icon">
        <TriangleAlert size={24} aria-hidden="true" />
      </span>
      <h2>{t('errors.storage')}</h2>
      <p role="alert">{t('errors.storageHint')}</p>
      <button type="button" className="action" onClick={retry}>
        {t('common.retry')}
      </button>
    </Card>
  )
}
