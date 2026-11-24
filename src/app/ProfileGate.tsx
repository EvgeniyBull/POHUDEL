import { Navigate, Outlet, useLocation } from 'react-router'
import { StorageError } from '../components/shared/StorageError'
import { Skeleton } from '../components/ui/Skeleton'
import { useStoredData } from '../hooks/useStoredData'
import { nutritionRepository } from '../services/storage/indexeddb'
import { ProfileContext } from './profile-context'
import { paths } from './routes'

const getSettings = () => nutritionRepository.getSettings()

export function ProfileGate() {
  const { pathname } = useLocation()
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
