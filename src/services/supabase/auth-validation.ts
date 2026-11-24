export const passwordMinimum = 8

export function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function passwordIssue(password: string, confirmation: string) {
  if ([...password].length < passwordMinimum) return 'auth.weakPassword'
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

export function authIssue(error: unknown) {
  if (error instanceof TypeError) return 'auth.network'
  if (!error || typeof error !== 'object') return 'auth.failed'
  const status = 'status' in error ? error.status : undefined
  const code = 'code' in error ? error.code : undefined
  if (code === 'invalid_credentials') return 'auth.invalidCredentials'
  if (code === 'email_not_confirmed') return 'auth.verificationRequired'
  if (code === 'weak_password') return 'auth.passwordPolicy'
  if (code === 'otp_expired' || code === 'flow_state_not_found')
    return 'auth.linkInvalid'
  if (status === 429 || code === 'over_email_send_rate_limit')
    return 'auth.rateLimited'
  if (code === 'session_not_found' || status === 401)
    return 'auth.sessionExpired'
  if (
    status === 0 ||
    ('name' in error && error.name === 'AuthRetryableFetchError')
  )
    return 'auth.network'
  return 'auth.failed'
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
