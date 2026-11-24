import { useLocale } from '../../i18n/useLocale'
import { Link } from 'react-router'
import { useAccount } from '../../app/account-context'
import { paths } from '../../app/routes'
import { BrandMark } from '../../components/shared/BrandMark'
import { PageHeader } from '../../components/shared/PageHeader'
import { supabase } from '../../services/supabase/client'
import { ProfileForm } from './ProfileForm'

export function Component() {
  const { t } = useLocale()
  const account = useAccount()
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
      {supabase && !('id' in account) && (
        <div className="form-actions">
          <Link to={paths.login} className="text-link">
            {t('auth.login')}
          </Link>
          <Link to={paths.register} className="text-link">
            {t('auth.register')}
          </Link>
        </div>
      )}
    </main>
  )
}
