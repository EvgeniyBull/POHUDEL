import { createContext, useContext } from 'react'

export type AccountIdentity = {
  id: string
  email: string
  emailVerified: boolean
  providers?: ('email' | 'google')[]
}

export type AccountState =
  | { kind: 'loading' | 'guest' | 'expired' }
  | ({ kind: 'verified' | 'cached' } & AccountIdentity)

export const AccountContext = createContext<AccountState>({ kind: 'guest' })

export function useAccount() {
  return useContext(AccountContext)
}

export const GuestAccessContext = createContext<() => void>(() => {})

export function useGuestAccess() {
  return useContext(GuestAccessContext)
}
