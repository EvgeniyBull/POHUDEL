import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Navigate, Outlet, useMatch } from 'react-router'
import { Skeleton } from '../components/ui/Skeleton'
import { supabase, supabaseProject } from '../services/supabase/client'
import {
  missingSessionOutcome,
  sessionOutcome,
} from '../services/supabase/session-policy'
import {
  guestModeSelected,
  requiresWelcome,
  setGuestMode,
} from '../services/supabase/account-entry'
import {
  IndexedDbNutritionRepository,
  nutritionRepository,
} from '../services/storage/indexeddb'
import { AccountContext, GuestAccessContext } from './account-context'
import type { AccountIdentity, AccountState } from './account-context'
import { NutritionContext } from './nutrition-context'
import { paths } from './routes'
const DiarySyncProvider = lazy(() =>
  import('./DiarySyncProvider').then(({ DiarySyncProvider }) => ({
    default: DiarySyncProvider,
  })),
)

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
  const authScreen = useMatch('/auth/*')
  const welcome = useMatch(paths.welcome)
  const [guestSelected, setGuestSelected] = useState(() => {
    try {
      return guestModeSelected(window.localStorage)
    } catch {
      return false
    }
  })
  const [account, setAccount] = useState<AccountState>(
    supabase ? { kind: 'loading' } : { kind: 'guest' },
  )

  useEffect(() => {
    if (!supabase) return
    const auth = supabase.auth
    let currentSession: Session | null = null
    let sequence = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    function disableGuest() {
      setGuestSelected(false)
      try {
        setGuestMode(window.localStorage, false)
      } catch {
        /* Storage unavailable. */
      }
    }

    function schedule(session: Session | null, error?: unknown) {
      currentSession = session
      const request = ++sequence
      clearTimeout(timer)
      if (!session) {
        const next = missingSessionOutcome(
          readIdentity(),
          error,
          !navigator.onLine,
        )
        if (next.kind === 'expired') {
          rememberIdentity(null)
          disableGuest()
        }
        setAccount(next)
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
        if (next.kind === 'verified' && verified) {
          rememberIdentity(verified)
          disableGuest()
        } else if (next.kind === 'expired') {
          rememberIdentity(null)
          disableGuest()
        }
        setAccount(next)
      }, 0)
    }

    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        rememberIdentity(null)
        disableGuest()
        schedule(null)
        return
      }
      // The SDK can emit a null INITIAL_SESSION after a retryable refresh
      // failure. Inspect getSession's error before discarding verified cache.
      if (
        !session &&
        event === 'INITIAL_SESSION' &&
        navigator.onLine &&
        readIdentity()
      ) {
        timer = setTimeout(refresh, 0)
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
            else schedule(null, error)
          })
          .catch((issue: unknown) => {
            if (request === sequence) schedule(null, issue)
          })
      }
    }
    let lastForeground = -Infinity
    const foreground = () => {
      if (document.visibilityState !== 'visible') {
        lastForeground = -Infinity
        return
      }
      const now = Date.now()
      if (now - lastForeground < 1000) return
      lastForeground = now
      refresh()
    }
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    window.addEventListener('focus', foreground)
    window.addEventListener('pageshow', foreground)
    document.addEventListener('visibilitychange', foreground)
    return () => {
      ++sequence
      clearTimeout(timer)
      subscription.unsubscribe()
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
      window.removeEventListener('focus', foreground)
      window.removeEventListener('pageshow', foreground)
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
  const journal = repository.diaryJournal
  if (requiresWelcome(account.kind, guestSelected) && !welcome && !authScreen)
    return <Navigate to={paths.welcome} replace />

  function enterGuest() {
    setGuestSelected(true)
    try {
      setGuestMode(window.localStorage, true)
    } catch {
      /* Storage unavailable. */
    }
  }
  return (
    <AccountContext.Provider value={account}>
      <GuestAccessContext.Provider value={enterGuest}>
        <NutritionContext.Provider value={repository}>
          {/* Keep the auth outlet mounted while verification switches its storage scope. */}
          {journal && !authScreen ? (
            <Suspense fallback={<AccountLoading />}>
              <DiarySyncProvider
                key={accountId}
                journal={journal}
                verified={account.kind === 'verified'}
              >
                <Outlet />
              </DiarySyncProvider>
            </Suspense>
          ) : (
            <Outlet />
          )}
        </NutritionContext.Provider>
      </GuestAccessContext.Provider>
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
