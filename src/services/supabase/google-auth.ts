import type {
  SignInWithOAuthCredentials,
  SupabaseClient,
} from '@supabase/supabase-js'
import { isTransientAuthIssue, safeNextPath } from './auth-validation.ts'

const returnKey = 'pohudel.google-return'
const flowLifetime = 15 * 60_000

export function googleOptions(redirectTo: string): SignInWithOAuthCredentials {
  return {
    provider: 'google',
    options: {
      redirectTo,
      scopes: 'openid email profile',
      skipBrowserRedirect: true,
    },
  }
}

export function readOAuthReturn(search: string, hash: string) {
  const query = new URLSearchParams(search)
  const fragment = new URLSearchParams(hash.replace(/^#/, ''))
  for (const params of [query, fragment]) {
    if (params.has('error') || params.has('error_code')) {
      if (
        ['otp_expired', 'email_link_invalid'].includes(
          params.get('error_code') ?? '',
        )
      )
        return { kind: 'other' } as const
      const cancelled = [
        params.get('error'),
        params.get('error_code'),
      ].includes('access_denied')
      return { kind: cancelled ? 'cancelled' : 'failed' } as const
    }
  }
  if (!query.has('code') && !query.has('sb_flow_id'))
    return { kind: 'other' } as const
  const code = query.get('code')
  const flowId = query.get('sb_flow_id')
  const valid = /^[A-Za-z0-9_-]{12,512}$/
  if (
    !code ||
    !valid.test(code) ||
    (flowId !== null && !valid.test(flowId)) ||
    query.getAll('code').length !== 1 ||
    query.getAll('sb_flow_id').length > 1 ||
    query.has('token_hash')
  )
    return { kind: 'failed' } as const
  return {
    kind: 'code',
    code,
    options: flowId ? { flowId } : undefined,
  } as const
}

export function googleAuthorizeUrl(destination: string, project: string) {
  const url = new URL(destination)
  if (
    url.origin !== project ||
    url.pathname !== '/auth/v1/authorize' ||
    url.searchParams.get('provider') !== 'google' ||
    url.username ||
    url.password
  )
    throw new Error('Unexpected OAuth endpoint')
  return url.href
}

export async function startGoogle(
  auth: Pick<SupabaseClient['auth'], 'signInWithOAuth'>,
  project: string,
  callback: string,
  next: string,
  storage: Pick<Storage, 'setItem'>,
) {
  const result = await auth.signInWithOAuth(googleOptions(callback))
  if (result.error) throw result.error
  if (!result.data.url) throw new Error('Missing OAuth endpoint')
  const url = googleAuthorizeUrl(result.data.url, project)
  storage.setItem(
    returnKey,
    JSON.stringify({ next: safeNextPath(next), at: Date.now() }),
  )
  return url
}

export function takeGoogleReturn(
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  now = Date.now(),
) {
  try {
    const raw = storage.getItem(returnKey)
    storage.removeItem(returnKey)
    const value: unknown = JSON.parse(raw ?? 'null')
    if (
      typeof value === 'object' &&
      value !== null &&
      'next' in value &&
      'at' in value &&
      typeof value.at === 'number' &&
      now >= value.at &&
      now - value.at <= flowLifetime
    )
      return safeNextPath(value.next)
  } catch {
    return null
  }
  return null
}

export async function redeemAuthCode(
  auth: {
    exchangeCodeForSession(
      code: string,
      options?: { flowId: string },
    ): Promise<{
      data: {
        user: { id: string; is_anonymous?: boolean } | null
        session: unknown
        redirectType?: string | null
      }
      error: unknown
    }>
  },
  callback: Extract<ReturnType<typeof readOAuthReturn>, { kind: 'code' }>,
) {
  try {
    const { data, error } = await auth.exchangeCodeForSession(
      callback.code,
      callback.options,
    )
    if (error)
      return {
        kind: isTransientAuthIssue(error) ? 'network' : 'failed',
      } as const
    if (!data.session || !data.user || data.user.is_anonymous)
      return { kind: 'failed' } as const
    return data.redirectType === 'recovery'
      ? ({ kind: 'recovery', userId: data.user.id } as const)
      : ({ kind: 'signedIn' } as const)
  } catch (error) {
    return { kind: isTransientAuthIssue(error) ? 'network' : 'failed' } as const
  }
}
