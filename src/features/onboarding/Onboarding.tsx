import { useLocale } from '../../i18n/useLocale'
import { Link } from 'react-router'
import { useAccount } from '../../app/account-context'
import { useNutritionRepository } from '../../app/nutrition-context'
import { useState } from 'react'
import { paths } from '../../app/routes'
import { BrandMark } from '../../components/shared/BrandMark'
import { PageHeader } from '../../components/shared/PageHeader'
import { supabase } from '../../services/supabase/client'
import { ProfileForm } from './ProfileForm'

export function Component() {
  const { t } = useLocale()
  const account = useAccount()
  const repository = useNutritionRepository()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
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
      <div className="form-actions">
        <button
          className="action action-secondary"
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true)
            setFailed(false)
            try {
              await repository.saveGoalSelection({ mode: 'none' })
            } catch {
              setFailed(true)
            } finally {
              setPending(false)
            }
          }}
        >
          {t('targetModes.skipSetup')}
        </button>
      </div>
      {failed && (
        <p className="form-error" role="alert">
          {t('errors.saveProfile')}
        </p>
      )}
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
