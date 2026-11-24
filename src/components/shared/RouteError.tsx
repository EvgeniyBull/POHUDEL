import { useLocale } from '../../i18n/useLocale'
import { TriangleAlert } from 'lucide-react'
import { paths } from '../../app/routes'
import { ActionLink } from '../ui/Action'
import { EmptyState } from '../ui/EmptyState'
import { PageHeader } from './PageHeader'

export function RouteError() {
  const { t } = useLocale()
  return (
    <main className="error-page">
      <h1>{t('common.error')}</h1>
      <EmptyState icon={TriangleAlert} title={t('errors.route')}>
        {t('errors.routeHint')}
      </EmptyState>
      <button
        type="button"
        className="action"
        onClick={() => window.location.reload()}
      >
        {t('common.reload')}
      </button>
    </main>
  )
}

export function NotFound() {
  const { t } = useLocale()
  return (
    <>
      <PageHeader title={t('errors.notFound')} description="404" />
      <EmptyState icon={TriangleAlert} title={t('errors.notFoundHint')}>
        <ActionLink to={paths.home}>{t('errors.home')}</ActionLink>
      </EmptyState>
    </>
  )
}
