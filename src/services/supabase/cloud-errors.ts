export type CloudErrorKind =
  | 'authentication-required'
  | 'authentication-expired'
  | 'permission'
  | 'network'
  | 'not-found'
  | 'deleted'
  | 'validation'
  | 'unique'
  | 'foreign-key'
  | 'conflict'
  | 'rate-limit'
  | 'invalid-response'
  | 'server'

export class CloudError extends Error {
  readonly kind: CloudErrorKind
  readonly code?: string
  readonly retryable: boolean
  readonly actualRevision?: string

  constructor(kind: CloudErrorKind, code?: string, actualRevision?: string) {
    super(kind)
    this.name = 'CloudError'
    this.kind = kind
    this.code = code
    this.actualRevision = actualRevision
    this.retryable =
      kind === 'network' || kind === 'rate-limit' || kind === 'server'
  }
}

export function cloudError(
  status: number,
  code?: string,
  detail?: string | null,
): CloudError {
  if (code === 'PT401') return new CloudError('authentication-required', code)
  if (status === 401 || code === 'session_not_found' || code === 'PGRST303')
    return new CloudError('authentication-expired', code)
  if (status === 403 || code === '42501')
    return new CloudError('permission', code)
  if (status === 429 || code === '53300')
    return new CloudError('rate-limit', code)
  if (status === 0) return new CloudError('network', code)
  if (code === '23505') return new CloudError('unique', code)
  if (code === '23503') return new CloudError('foreign-key', code)
  if (code === 'PT404') return new CloudError('not-found', code)
  if (code === 'PT410') return new CloudError('deleted', code)
  if (code === 'PT409')
    return new CloudError(
      'conflict',
      code,
      detail && /^[1-9]\d{0,18}$/.test(detail) ? detail : undefined,
    )
  if (code === 'PT422' || code?.startsWith('22') || code?.startsWith('23'))
    return new CloudError('validation', code)
  return new CloudError('server', code)
}
