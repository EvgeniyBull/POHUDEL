export function configuredPositiveInteger(value: unknown, maximum: number) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined
  const number = Number(value)
  return number >= 1 && number <= maximum ? number : undefined
}

// The hosted password policy is authoritative. Only mirror a known minimum.
export const passwordMinimum = configuredPositiveInteger(
  import.meta.env?.VITE_AUTH_MIN_PASSWORD_LENGTH,
  72,
)

export function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function passwordIssue(
  password: string,
  confirmation: string,
  minimum = passwordMinimum,
) {
  if (!password) return 'auth.passwordRequired'
  if (minimum !== undefined && [...password].length < minimum)
    return 'auth.weakPassword'
  if (new TextEncoder().encode(password).length > 72) return 'auth.longPassword'
  if (password !== confirmation) return 'auth.passwordMismatch'
  return null
}

export function safeNextPath(path: unknown) {
  if (
    typeof path !== 'string' ||
    !/^\/(?!\/)/.test(path) ||
    /[\\\s]/.test(path)
  )
    return '/'
  const location = new URL(path, 'https://pohudel.example')
  return /^(?:\/|\/(?:diary|meal-planner|progress|scanner|profile)\/?)$/.test(
    location.pathname,
  )
    ? location.pathname + location.search + location.hash
    : '/'
}

export function authIssue(
  error: unknown,
  context?: 'send' | 'otp' | 'register',
) {
  if (error instanceof TypeError) return 'auth.network'
  if (!error || typeof error !== 'object') return 'auth.failed'
  const status = 'status' in error ? error.status : undefined
  const code = 'code' in error ? error.code : undefined
  if (code === 'invalid_app_origin') return 'auth.invalidOrigin'
  if (code === 'session_unverified') return 'auth.sessionUnverified'
  if (code === 'recovery_expired') return 'auth.recoveryExpired'
  if (code === 'reauthentication_needed') return 'auth.recoveryExpired'
  if (code === 'email_address_invalid') return 'auth.emailInvalid'
  if (code === 'invalid_credentials') return 'auth.invalidCredentials'
  if (code === 'email_not_confirmed') return 'auth.verificationRequired'
  if (code === 'weak_password') return 'auth.passwordPolicy'
  if (code === 'otp_expired' && context === 'otp') return 'auth.codeExpired'
  if (code === 'otp_expired' || code === 'flow_state_not_found')
    return 'auth.linkInvalid'
  if (context === 'otp' && code === 'validation_failed')
    return 'auth.codeInvalid'
  if (
    status === 429 ||
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit'
  )
    return 'auth.rateLimited'
  if (code === 'email_address_not_authorized') return 'auth.emailRestricted'
  if (code === 'email_provider_disabled') return 'auth.emailUnavailable'
  if (code === 'email_exists' || code === 'user_already_exists')
    return context === 'register'
      ? 'auth.registrationUnavailable'
      : 'auth.failed'
  if (code === 'session_not_found' || status === 401)
    return 'auth.sessionExpired'
  if (
    status === 0 ||
    ('name' in error && error.name === 'AuthRetryableFetchError')
  )
    return 'auth.network'
  if (
    (context === 'send' || context === 'register') &&
    (code === 'unexpected_failure' ||
      (typeof status === 'number' && status >= 500))
  )
    return 'auth.emailSendFailed'
  return context === 'register' ? 'auth.registrationFailed' : 'auth.failed'
}

export function isTransientAuthIssue(error: unknown) {
  return (
    authIssue(error) === 'auth.network' ||
    (typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      typeof error.status === 'number' &&
      error.status >= 500)
  )
}

const diagnosticCodes = new Set([
  'email_address_invalid',
  'email_address_not_authorized',
  'email_not_confirmed',
  'email_provider_disabled',
  'invalid_app_origin',
  'otp_expired',
  'over_email_send_rate_limit',
  'over_request_rate_limit',
  'reauthentication_needed',
  'recovery_expired',
  'session_not_found',
  'session_unverified',
  'unexpected_failure',
  'user_already_exists',
  'validation_failed',
  'weak_password',
])

export function reportAuthFailure(operation: string, issue: unknown) {
  if (!import.meta.env?.DEV) return
  const code =
    issue && typeof issue === 'object' && 'code' in issue ? issue.code : null
  console.warn(
    '[POHUDEL Auth]',
    operation,
    typeof code === 'string' && diagnosticCodes.has(code)
      ? code
      : authIssue(issue),
  )
}

export function readEmailLink(search: string) {
  const query = new URLSearchParams(search)
  const tokenHash = query.get('token_hash')
  const kind = query.get('type')
  if (
    query.has('error') ||
    !tokenHash ||
    !/^[A-Za-z0-9_-]{12,512}$/.test(tokenHash)
  )
    return null
  return kind === 'email' || kind === 'recovery' ? { tokenHash, kind } : null
}
