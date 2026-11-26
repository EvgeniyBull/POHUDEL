import { createContext, useContext } from 'react'
import type {
  DiaryJournal,
  DiarySyncSnapshot,
} from '../services/storage/diary-journal'
import type { GuestSummary } from '../services/storage/guest-data'

export type DiarySyncState = {
  snapshot?: DiarySyncSnapshot
  guestCount?: number
  guestSummary?: GuestSummary
  guestReadError: boolean
  retryGuestData(): void
  journal: DiaryJournal
  mode: 'connecting' | 'offline' | 'running' | 'ready' | 'error' | 'session'
  retry(): Promise<void>
  importGuest(): Promise<{ imported: number; skipped: number }>
}

export const DiarySyncContext = createContext<DiarySyncState | null>(null)
export const useDiarySync = () => useContext(DiarySyncContext)
