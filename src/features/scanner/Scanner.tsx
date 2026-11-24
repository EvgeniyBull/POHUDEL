import { useLocale } from '../../i18n/useLocale'
import { ScanLine } from 'lucide-react'
import { PageHeader } from '../../components/shared/PageHeader'
import { EmptyState } from '../../components/ui/EmptyState'

export function Component() {
  const { t } = useLocale()
  return (
    <>
      <PageHeader
        title={t('scanner.title')}
        description={t('navigation.scanner')}
      />
      <EmptyState icon={ScanLine} title={t('scanner.upcoming')}>
        {t('scanner.description')}
      </EmptyState>
    </>
  )
}
