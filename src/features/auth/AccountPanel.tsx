import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAccount } from '../../app/account-context'
import { useDiarySync } from '../../app/diary-sync-context'
import { useNutritionRepository } from '../../app/nutrition-context'
import { paths } from '../../app/routes'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import { authIssue } from '../../services/supabase/auth-validation'
import { supabase } from '../../services/supabase/client'
import { DiaryCloudPanel } from './DiaryCloudPanel'

export function AccountPanel() {
  const account = useAccount()
  const sync = useDiarySync()
  const repository = useNutritionRepository()
  const navigate = useNavigate()
  const { t, language } = useLocale()
  const working = useRef(false)
  const mounted = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function run(action: () => Promise<void>, failure?: string) {
    if (working.current) return
    working.current = true
    setPending(true)
    setError('')
    try {
      await action()
    } catch (issue) {
      if (mounted.current) setError(failure ?? authIssue(issue))
    } finally {
      working.current = false
      if (mounted.current) setPending(false)
    }
  }

  async function download() {
    const snapshot = await repository.exportData()
    if (!mounted.current) return
    const data = {
      ...snapshot,
      preferences: { ...snapshot.preferences, language },
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `pohudel-${data.exportedAt.slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const next = `?next=${encodeURIComponent(paths.profile)}`
  return (
    <Card className="form-card">
      <h2>{t('profile.account')}</h2>
      <div className="data-form">
        {'id' in account ? (
          <>
            <p className="account-email">{account.email}</p>
            {!!account.providers?.length && (
              <p className="field-hint">
                {t('auth.providerList', {
                  providers: new Intl.ListFormat(language).format(
                    account.providers.map((provider) =>
                      t(
                        provider === 'google'
                          ? 'auth.providerGoogle'
                          : 'auth.providerEmail',
                      ),
                    ),
                  ),
                })}
              </p>
            )}
            <p className="field-hint">
              {t(
                account.kind === 'cached'
                  ? 'auth.cached'
                  : account.emailVerified
                    ? 'auth.verified'
                    : 'auth.verificationRequired',
              )}
            </p>
            {sync ? (
              <DiaryCloudPanel />
            ) : (
              <p className="field-hint">{t('auth.localAccount')}</p>
            )}
            <div className="form-actions">
              {account.providers?.includes('email') && (
                <Link to={paths.forgot} className="action action-secondary">
                  {t('auth.forgot')}
                </Link>
              )}
              <button
                type="button"
                className="action action-secondary"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    if (!supabase) return
                    if (
                      sync &&
                      (await sync.journal.snapshot()).count &&
                      !window.confirm(t('diarySync.logoutWarning'))
                    )
                      return
                    const { error } = await supabase.auth.signOut({
                      scope: 'local',
                    })
                    if (error) throw error
                    if (mounted.current)
                      await navigate(paths.welcome, { replace: true })
                  }, 'auth.logoutFailed')
                }
              >
                {t('auth.logout')}
              </button>
            </div>
            <div>
              <h3>{t('auth.deleteAccount')}</h3>
              <p className="field-hint">{t('auth.deletionUnavailable')}</p>
            </div>
          </>
        ) : (
          <>
            <p>{t('auth.guest')}</p>
            <p className="field-hint">{t('auth.guestData')}</p>
            {account.kind === 'expired' && (
              <p role="status">{t('auth.sessionExpired')}</p>
            )}
            {supabase ? (
              <div className="form-actions">
                <Link to={paths.login + next} className="action">
                  {t('auth.login')}
                </Link>
                <Link
                  to={paths.register + next}
                  className="action action-secondary"
                >
                  {t('auth.register')}
                </Link>
              </div>
            ) : (
              <p className="field-hint">{t('auth.unavailable')}</p>
            )}
          </>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="action action-secondary"
            disabled={pending}
            onClick={() => void run(download, 'auth.exportFailed')}
          >
            {t('auth.export')}
          </button>
        </div>
        {error && (
          <p role="alert" className="form-error">
            {t(error)}
          </p>
        )}
      </div>
    </Card>
  )
}
