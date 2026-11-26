import { Link, Navigate, useNavigate } from 'react-router'
import { useAccount, useGuestAccess } from '../../app/account-context'
import { AccountLoading } from '../../app/AccountGate'
import { paths } from '../../app/routes'
import { BrandMark } from '../../components/shared/BrandMark'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'

export function Welcome() {
  const { t } = useLocale()
  const account = useAccount()
  const enterGuest = useGuestAccess()
  const navigate = useNavigate()
  if (account.kind === 'loading') return <AccountLoading />
  if ('id' in account) return <Navigate to={paths.home} replace />
  return (
    <main className="setup-content">
      <div className="brand setup-brand">
        <BrandMark />
        <span>POHUDEL</span>
      </div>
      <Card className="form-card">
        <div className="data-form">
          <h1>{t('auth.welcome')}</h1>
          {account.kind === 'expired' && (
            <p role="status">{t('auth.sessionExpired')}</p>
          )}
          <Link to={paths.login} className="action">
            {t('auth.login')}
          </Link>
          <Link to={paths.register} className="action action-secondary">
            {t('auth.register')}
          </Link>
          <button
            className="action action-secondary"
            type="button"
            onClick={() => {
              enterGuest()
              void navigate(paths.home, { replace: true })
            }}
          >
            {t('auth.guestContinue')}
          </button>
        </div>
      </Card>
    </main>
  )
}
