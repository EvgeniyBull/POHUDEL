import { createContext, useContext } from 'react'
import type { ProfileSettings } from '../types/nutrition'

export const ProfileContext = createContext<ProfileSettings | undefined>(
  undefined,
)

export function useProfileSettings() {
  const settings = useContext(ProfileContext)
  if (!settings) throw new Error('Profile settings are unavailable.')
  return settings
}
