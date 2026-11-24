import { useCallback, useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { StorageError } from '../components/shared/StorageError'
import { Skeleton } from '../components/ui/Skeleton'
import { Card } from '../components/ui/Card'
import { useStoredData } from '../hooks/useStoredData'
import { useLocale } from '../i18n/useLocale'
import { supabase } from '../services/supabase/client'
import { readCloudProfile } from '../services/supabase/cloud-profile'
import { useNutritionRepository } from './nutrition-context'
import { useAccount } from './account-context'
import { AccountLoading } from './AccountGate'
import { ProfileContext } from './profile-context'
import { paths } from './routes'

export function ProfileGate() {
  const account = useAccount()
  if (account.kind === 'loading') return <AccountLoading />
  return <ScopedProfile key={'id' in account ? account.id : 'guest'} />
}

function ScopedProfile() {
  const { pathname } = useLocation()
  const { t } = useLocale()
  const account = useAccount()
  const repository = useNutritionRepository()
  const getSettings = useCallback(() => repository.getSettings(), [repository])
  const { result, retry } = useStoredData(getSettings)
  const [localOnly, setLocalOnly] = useState(false)
  const [check, setCheck] = useState({
    attempt: 0,
    state: 'waiting' as 'waiting' | 'empty' | 'restored' | 'error',
  })
  const owner = account.kind === 'verified' ? account.id : undefined
  const needsProfile = result.kind === 'ready' && !result.value && !localOnly
  const { attempt } = check

  useEffect(() => {
    if (!owner || !needsProfile || !supabase) return
    const client = supabase
    const controller = new AbortController()
    let active = true
    const timeout = setTimeout(() => {
      controller.abort()
      if (active) setCheck({ attempt, state: 'error' })
    }, 8000)
    void (async () => {
      try {
        const settings = await readCloudProfile(
          client,
          owner,
          controller.signal,
        )
        if (!active || controller.signal.aborted) return
        if (settings) await repository.restoreSettings(settings)
        if (active && !controller.signal.aborted)
          setCheck({ attempt, state: settings ? 'restored' : 'empty' })
      } catch {
        if (active) setCheck({ attempt, state: 'error' })
      } finally {
        clearTimeout(timeout)
      }
    })()
    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [owner, needsProfile, repository, attempt])

  if (result.kind === 'loading')
    return (
      <main className="setup-content">
        <Skeleton />
      </main>
    )
  if (result.kind === 'error')
    return (
      <main className="setup-content">
        <StorageError retry={retry} />
      </main>
    )

  const settings = result.value
  if (
    needsProfile &&
    owner &&
    (check.state === 'waiting' || check.state === 'restored')
  )
    return <AccountLoading />
  if (
    needsProfile &&
    (account.kind === 'cached' || (owner && check.state === 'error'))
  )
    return (
      <main className="setup-content">
        <Card className="form-card">
          <p role="status">{t('auth.cloudProfileUnavailable')}</p>
          <div className="form-actions">
            {owner && (
              <button
                type="button"
                className="action"
                onClick={() => {
                  setCheck({ attempt: attempt + 1, state: 'waiting' })
                }}
              >
                {t('common.retry')}
              </button>
            )}
            <button
              type="button"
              className="action action-secondary"
              onClick={() => setLocalOnly(true)}
            >
              {t('auth.setUpLocally')}
            </button>
          </div>
        </Card>
      </main>
    )
  const onboarding =
    pathname.toLowerCase().replace(/\/+$/, '') === paths.onboarding
  if (!settings && !onboarding)
    return <Navigate to={paths.onboarding} replace />
  if (settings && onboarding) return <Navigate to={paths.home} replace />

  return (
    <ProfileContext.Provider value={settings}>
      <Outlet />
    </ProfileContext.Provider>
  )
}
