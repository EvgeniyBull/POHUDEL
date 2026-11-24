import { useCallback } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { StorageError } from '../components/shared/StorageError'
import { Skeleton } from '../components/ui/Skeleton'
import { useStoredData } from '../hooks/useStoredData'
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
  const repository = useNutritionRepository()
  const getSettings = useCallback(() => repository.getSettings(), [repository])
  const { result, retry } = useStoredData(getSettings)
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
