import { useCallback, useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { StorageError } from '../components/shared/StorageError'
import { Skeleton } from '../components/ui/Skeleton'
import { Card } from '../components/ui/Card'
import { useStoredData } from '../hooks/useStoredData'
import { useLocale } from '../i18n/useLocale'
import { supabase } from '../services/supabase/client'
import { useNutritionRepository } from './nutrition-context'
import { useAccount } from './account-context'
import { AccountLoading } from './AccountGate'
import { ProfileContext } from './profile-context'
import { paths } from './routes'
import { useDiarySync } from './diary-sync-context'
import { GuestImportPrompt } from '../features/auth/GuestImportPrompt'
import { guestOfferOnEntry } from '../services/supabase/account-entry'

export function ProfileGate() {
  const account = useAccount()
  if (account.kind === 'loading') return <AccountLoading />
  return <ScopedProfile key={'id' in account ? account.id : 'guest'} />
}

function ScopedProfile() {
  const location = useLocation()
  const { pathname } = location
  const navigate = useNavigate()
  const { t } = useLocale()
  const account = useAccount()
  const repository = useNutritionRepository()
  const sync = useDiarySync()
  const getSetup = useCallback(() => repository.getProfileSetup(), [repository])
  const { result, retry } = useStoredData(getSetup)
  const [localOnly, setLocalOnly] = useState(false)
  const [check, setCheck] = useState({
    attempt: 0,
    state: 'waiting' as 'waiting' | 'empty' | 'restored' | 'error',
  })
  const owner = account.kind === 'verified' ? account.id : undefined
  const offerGuest = guestOfferOnEntry(location.state, owner)
  const clearGuestOffer = useCallback(() => {
    void navigate(
      { pathname, search: location.search, hash: location.hash },
      { replace: true, state: null },
    )
  }, [navigate, pathname, location.search, location.hash])
  const needsProfile =
    result.kind === 'ready' && !result.value.settings && !localOnly
  const { attempt } = check

  useEffect(() => {
    if (
      offerGuest &&
      sync?.snapshot &&
      (sync.snapshot.guestDeferred ||
        sync.snapshot.guestImport ||
        sync.guestCount === 0)
    )
      clearGuestOffer()
  }, [offerGuest, sync?.snapshot, sync?.guestCount, clearGuestOffer])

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
        const [{ openCloudRepository }, { mapSettings }] = await Promise.all([
          import('../services/supabase/cloud-repository'),
          import('../services/supabase/cloud-transactions'),
        ])
        controller.signal.throwIfAborted()
        const remote = await openCloudRepository(client, owner)
        controller.signal.throwIfAborted()
        const settings = mapSettings(
          await remote.readSettings(controller.signal),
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

  const { settings, needsSetup } = result.value
  if (
    offerGuest &&
    sync?.snapshot &&
    !localOnly &&
    !sync.snapshot.guestDeferred &&
    !sync.snapshot.guestImport &&
    ((sync.guestCount ?? 0) > 0 || sync.guestReadError)
  )
    return <GuestImportPrompt sync={sync} onContinue={clearGuestOffer} />

  // Finish the read-only guest check before starting the new account wizard.
  if (
    offerGuest &&
    sync &&
    !localOnly &&
    !sync.snapshot?.guestDeferred &&
    !sync.snapshot?.guestImport &&
    (sync.guestSummary === undefined || sync.snapshot === undefined) &&
    !sync.guestReadError &&
    sync.mode !== 'error'
  )
    return <AccountLoading />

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
  if (needsSetup && !onboarding)
    return <Navigate to={paths.onboarding} replace />
  if (!needsSetup && onboarding) return <Navigate to={paths.home} replace />

  return (
    <ProfileContext.Provider value={settings}>
      <Outlet />
    </ProfileContext.Provider>
  )
}
