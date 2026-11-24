import { useLocale } from '../../i18n/useLocale'
import { BrandMark } from '../../components/shared/BrandMark'
import { PageHeader } from '../../components/shared/PageHeader'
import { ProfileForm } from './ProfileForm'

export function Component() {
  const { t } = useLocale()
  return (
    <main className="setup-content">
      <div className="brand setup-brand">
        <BrandMark />
        <span>POHUDEL</span>
      </div>
      <PageHeader
        title={t('onboarding.title')}
        description={t('onboarding.context')}
      />
      <ProfileForm />
    </main>
  )
}
