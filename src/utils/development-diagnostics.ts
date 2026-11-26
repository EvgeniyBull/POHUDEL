import { DomainError } from './DomainError.ts'

const knownErrors = new Set([
  'AbortError',
  'ConstraintError',
  'DataCloneError',
  'DataError',
  'DatabaseClosedError',
  'InvalidStateError',
  'NotFoundError',
  'OpenFailedError',
  'QuotaExceededError',
  'ReadOnlyError',
  'ReferenceError',
  'SecurityError',
  'TransactionInactiveError',
  'TypeError',
  'UnknownError',
  'VersionError',
])

export function diagnosticDetails(issue: unknown) {
  const error = issue instanceof Error ? issue : undefined
  // Keep only application frame locations. Stack messages, URL origins,
  // query strings, and exception payloads may contain private values.
  const stack = (error?.stack ?? '')
    .split('\n')
    .flatMap((line) => {
      if (!/^\s*at\s|^[\w.$<> -]*@(?:https?:|file:)/.test(line)) return []
      const match = line.match(
        /\/(src|assets|\.vite\/deps)\/([\w./-]+\.(?:tsx?|jsx?|mjs))(?:\?[^\s)]*)?:(\d+):(\d+)\)?\s*$/,
      )
      return match ? [`${match[1]}/${match[2]}:${match[3]}:${match[4]}`] : []
    })
    .slice(0, 8)
  return {
    code: error && knownErrors.has(error.name) ? error.name : 'UnexpectedError',
    stack,
  }
}

export function reportDevelopmentError(
  operation: string,
  issue: unknown,
  context?: Record<string, string | boolean>,
) {
  if (import.meta.env?.DEV && !(issue instanceof DomainError)) {
    console.error('[POHUDEL]', operation, {
      ...diagnosticDetails(issue),
      ...context,
    })
  }
}
