import { useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Outlet } from 'react-router'
import { Skeleton } from '../components/ui/Skeleton'
import { supabase, supabaseProject } from '../services/supabase/client'
import { sessionOutcome } from '../services/supabase/session-policy'
import {
  IndexedDbNutritionRepository,
  nutritionRepository,
} from '../services/storage/indexeddb'
import { AccountContext } from './account-context'
import type { AccountIdentity, AccountState } from './account-context'
import { NutritionContext } from './nutrition-context'

const cacheKey =
  supabaseProject && `pohudel.verified-account:${supabaseProject}`

function readIdentity(): AccountIdentity | null {
  if (!cacheKey) return null
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(cacheKey) ?? 'null')
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      typeof parsed.id === 'string' &&
      'email' in parsed &&
      typeof parsed.email === 'string' &&
      'emailVerified' in parsed &&
      typeof parsed.emailVerified === 'boolean'
    )
      return {
        id: parsed.id,
        email: parsed.email,
        emailVerified: parsed.emailVerified,
        providers:
          'providers' in parsed && Array.isArray(parsed.providers)
            ? parsed.providers.filter(
                (value): value is 'email' | 'google' =>
                  value === 'email' || value === 'google',
              )
            : undefined,
      }
  } catch {
    return null
  }
  return null
}

function rememberIdentity(identity: AccountIdentity | null) {
  if (!cacheKey) return
  try {
    if (identity) localStorage.setItem(cacheKey, JSON.stringify(identity))
    else localStorage.removeItem(cacheKey)
  } catch {
    // Session access still works when this optional cache is unavailable.
  }
}

export function AccountGate() {
  const [account, setAccount] = useState<AccountState>(
    supabase ? { kind: 'loading' } : { kind: 'guest' },
  )

  useEffect(() => {
    if (!supabase) return
    const auth = supabase.auth
    let currentSession: Session | null = null
    let sequence = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    function schedule(session: Session | null) {
      currentSession = session
      const request = ++sequence
      clearTimeout(timer)
      if (!session) {
        const previous = readIdentity()
        rememberIdentity(null)
        setAccount({ kind: previous ? 'expired' : 'guest' })
        return
      }
      const sessionId = session.user.id
      if (readIdentity()?.id !== sessionId) rememberIdentity(null)
      setAccount((previous) =>
        'id' in previous && previous.id === sessionId
          ? previous
          : { kind: 'loading' },
      )
      timer = setTimeout(async () => {
        const offline = !navigator.onLine
        let verified: AccountIdentity | null = null
        let issue: unknown
        try {
          if (!offline) {
            const { data, error } = await auth.getUser(session.access_token)
            issue = error
            if (data.user && !data.user.is_anonymous)
              verified = {
                id: data.user.id,
                email: data.user.email ?? '',
                emailVerified: Boolean(data.user.email_confirmed_at),
                providers: [
                  ...new Set(
                    data.user.identities?.map(({ provider }) => provider),
                  ),
                ].filter(
                  (provider): provider is 'email' | 'google' =>
                    provider === 'email' || provider === 'google',
                ),
              }
          }
        } catch (error) {
          issue = error
        }
        if (request !== sequence) return
        const next = sessionOutcome(
          verified,
          issue,
          sessionId,
          readIdentity(),
          offline,
        )
        if (next.kind === 'verified' && verified) rememberIdentity(verified)
        else if (next.kind === 'expired') rememberIdentity(null)
        setAccount(next)
      }, 0)
    }

    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        rememberIdentity(null)
        schedule(null)
        return
      }
      schedule(session)
    })
    const refresh = () => {
      if (currentSession) schedule(currentSession)
      else {
        const request = sequence
        void auth
          .getSession()
          .then(({ data, error }) => {
            if (request !== sequence) return
            if (data.session) schedule(data.session)
            else if (!error && navigator.onLine) schedule(null)
          })
          .catch(() => {})
      }
    }
    const foreground = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    document.addEventListener('visibilitychange', foreground)
    return () => {
      ++sequence
      clearTimeout(timer)
      subscription.unsubscribe()
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
      document.removeEventListener('visibilitychange', foreground)
    }
  }, [])

  const accountId = 'id' in account ? account.id : undefined
  const repository = useMemo(
    () =>
      accountId && supabaseProject
        ? IndexedDbNutritionRepository.forAccount(accountId, supabaseProject)
        : nutritionRepository,
    [accountId],
  )
  return (
    <AccountContext.Provider value={account}>
      <NutritionContext.Provider value={repository}>
        <Outlet />
      </NutritionContext.Provider>
    </AccountContext.Provider>
  )
}

export function AccountLoading() {
  return (
    <main className="setup-content">
      <Skeleton />
    </main>
  )
}
