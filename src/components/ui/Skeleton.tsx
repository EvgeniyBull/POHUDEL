import { useLocale } from '../../i18n/useLocale'
export function Skeleton() {
  const { t } = useLocale()
  return (
    <div role="status" className="skeleton-state">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-card" />
    </div>
  )
}
