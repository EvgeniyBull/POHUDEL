import { isTransientAuthIssue } from './auth-validation.ts'

export function sessionOutcome<T extends { id: string }>(
  user: T | null,
  error: unknown,
  sessionId: string | undefined,
  cached: T | null,
  offline: boolean,
) {
  if (user && user.id === sessionId && !error)
    return { kind: 'verified' as const, ...user }
  if (
    ((offline && !error) || isTransientAuthIssue(error)) &&
    cached?.id === sessionId &&
    cached
  )
    return { kind: 'cached' as const, ...cached }
  return { kind: 'expired' as const }
}
