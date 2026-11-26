import type {
  AuthResponse,
  Session,
  SupabaseClient,
} from '@supabase/supabase-js'
import { configuredPositiveInteger, validEmail } from './auth-validation.ts'
import { authRedirectOptions } from './auth-redirect.ts'
import { newEmailSignup } from './account-entry.ts'
import type { PendingSignup } from './account-entry.ts'

type Auth = SupabaseClient['auth']
export type EmailOtpMode = 'register' | 'forgot'

const resendSeconds =
  configuredPositiveInteger(import.meta.env?.VITE_AUTH_RESEND_SECONDS, 3600) ??
  60
const configuredOtpLength =
  configuredPositiveInteger(import.meta.env?.VITE_AUTH_OTP_LENGTH, 10) ?? 0
const otpLength = configuredOtpLength >= 6 ? configuredOtpLength : undefined
const pendingLifetime = 24 * 60 * 60_000

export type PendingEmail = {
  email: string
  startedAt: number
  retryAt: number
  signup?: PendingSignup
}

export async function requestEmailCode(
  auth: Pick<Auth, 'resend' | 'resetPasswordForEmail'>,
  mode: EmailOtpMode,
  email: string,
  origin: string,
) {
  const options = authRedirectOptions(origin)
  const { error } =
    mode === 'register'
      ? await auth.resend({ type: 'signup', email, options: options.email })
      : await auth.resetPasswordForEmail(email, options.redirect)
  if (error && !(mode === 'forgot' && error.code === 'user_not_found'))
    throw error
}

function pendingKey(project: string, mode: EmailOtpMode) {
  return `pohudel.pending-email:${project}:${mode}`
}

export function emailCode(value: string) {
  return value.replace(/\s/g, '')
}

export function validEmailCode(value: string, length = otpLength) {
  return (
    /^\d{6,10}$/.test(value) &&
    (length === undefined || value.length === length)
  )
}

export function nextEmailAttempt(
  email: string,
  cooldown = resendSeconds,
  now = Date.now(),
) {
  return { email, startedAt: now, retryAt: now + cooldown * 1000 }
}

export function secondsUntilRetry(retryAt: number, now = Date.now()) {
  return Math.max(0, Math.ceil((retryAt - now) / 1000))
}

export function readPendingEmail(
  storage: Pick<Storage, 'getItem'>,
  project: string,
  mode: EmailOtpMode,
  now = Date.now(),
): PendingEmail | null {
  try {
    const value: unknown = JSON.parse(
      storage.getItem(pendingKey(project, mode)) ?? 'null',
    )
    if (
      value &&
      typeof value === 'object' &&
      'email' in value &&
      typeof value.email === 'string' &&
      validEmail(value.email) &&
      'startedAt' in value &&
      typeof value.startedAt === 'number' &&
      value.startedAt <= now &&
      now - value.startedAt < pendingLifetime &&
      'retryAt' in value &&
      typeof value.retryAt === 'number' &&
      value.retryAt >= value.startedAt &&
      value.retryAt <= value.startedAt + 3600_000
    ) {
      const signup = 'signup' in value ? value.signup : undefined
      return {
        email: value.email,
        startedAt: value.startedAt,
        retryAt: value.retryAt,
        signup:
          signup !== null &&
          typeof signup === 'object' &&
          'id' in signup &&
          typeof signup.id === 'string' &&
          'marker' in signup &&
          typeof signup.marker === 'string'
            ? { id: signup.id, marker: signup.marker }
            : undefined,
      }
    }
  } catch {
    return null
  }
  return null
}

export function writePendingEmail(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  project: string,
  mode: EmailOtpMode,
  pending: PendingEmail | null,
) {
  try {
    const key = pendingKey(project, mode)
    if (pending) {
      const { email, startedAt, retryAt, signup } = pending
      storage.setItem(
        key,
        JSON.stringify({ email, startedAt, retryAt, signup }),
      )
    } else storage.removeItem(key)
  } catch {
    // Storage may be disabled. The mounted form still retains the pending step.
  }
}

export function classifiedSignup(response: AuthResponse) {
  if (response.error) throw response.error
  if (!response.data.session) return { kind: 'pending' } as const
  const user = response.data.user
  if (!user || user.is_anonymous || !user.email_confirmed_at)
    throw authFailure('session_unverified')
  return {
    kind: 'session',
    userId: user.id,
    session: response.data.session,
  } as const
}

function authFailure(code: 'session_unverified' | 'recovery_expired') {
  return Object.assign(new Error(code), { code })
}

async function verifyIdentity(
  auth: Pick<Auth, 'getUser'>,
  session: Session,
  id: string,
) {
  const { data, error } = await auth.getUser(session.access_token)
  if (error) throw error
  if (data.user?.id !== id || data.user.is_anonymous)
    throw authFailure('session_unverified')
  return data.user
}

export async function confirmSignupSession(
  auth: Pick<Auth, 'getUser'>,
  session: Session,
  id: string,
) {
  const user = await verifyIdentity(auth, session, id)
  if (!user.email_confirmed_at) throw authFailure('session_unverified')
  return user.id
}

export async function verifyEmailCode(
  auth: Pick<Auth, 'verifyOtp' | 'getUser'>,
  mode: EmailOtpMode,
  email: string,
  token: string,
  signup?: PendingSignup,
) {
  const { data, error } = await auth.verifyOtp({
    email,
    token,
    type: mode === 'register' ? 'email' : 'recovery',
  })
  if (error) throw error
  if (!data.session || !data.user || data.user.is_anonymous)
    throw authFailure('session_unverified')
  const user = await verifyIdentity(auth, data.session, data.user.id)
  if (mode === 'register') {
    if (!user.email_confirmed_at) throw authFailure('session_unverified')
    return { id: user.id, offerGuestImport: newEmailSignup(user, signup) }
  }
  if (!grantPasswordRecovery(data.session, data.user.id))
    throw authFailure('recovery_expired')
  return { id: user.id, offerGuestImport: false }
}

let recovery: { id: string; sessionId: string; expiresAt: number } | undefined

function sessionId(session: Session) {
  try {
    const part = session.access_token.split('.')[1]
    if (!part) return null
    const value: unknown = JSON.parse(
      atob(part.replace(/-/g, '+').replace(/_/g, '/')),
    )
    return typeof value === 'object' &&
      value !== null &&
      'session_id' in value &&
      typeof value.session_id === 'string' &&
      value.session_id
      ? value.session_id
      : null
  } catch {
    return null
  }
}

export function grantPasswordRecovery(
  session: Session,
  id: string,
  now = Date.now(),
) {
  const proof = sessionId(session)
  if (!proof || id !== session.user.id || session.user.is_anonymous)
    return false
  recovery = { id, sessionId: proof, expiresAt: now + 15 * 60_000 }
  return true
}

export function recoveryAllowed(id?: string, now = Date.now()) {
  return (
    !!recovery &&
    recovery.expiresAt > now &&
    (id === undefined || recovery.id === id)
  )
}

export function clearRecoveryGrant() {
  recovery = undefined
}

export function recoveryDeadline(id?: string) {
  return recovery && recovery.id === id ? recovery.expiresAt : undefined
}

export async function saveRecoveredPassword(
  auth: Pick<Auth, 'getSession' | 'getUser' | 'updateUser'>,
  password: string,
) {
  const grant = recovery
  if (!grant || !recoveryAllowed()) throw authFailure('recovery_expired')
  const { data, error } = await auth.getSession()
  if (error) throw error
  const session = data.session
  if (
    !session ||
    session.user.id !== grant.id ||
    sessionId(session) !== grant.sessionId
  )
    throw authFailure('recovery_expired')
  await verifyIdentity(auth, session, grant.id)
  if (grant !== recovery || !recoveryAllowed())
    throw authFailure('recovery_expired')
  const result = await auth.updateUser({ password })
  if (result.error) throw result.error
  if (grant === recovery) clearRecoveryGrant()
}
