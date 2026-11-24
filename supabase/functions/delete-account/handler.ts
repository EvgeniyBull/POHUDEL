type VerifiedIdentity = {
  id: string
  authenticationMethods: unknown
}

type DeleteAccountDependencies = {
  verifyIdentity(token: string): Promise<VerifiedIdentity | null>
  hardDelete(userId: string): Promise<void>
  now(): number
}

function isRecentSignIn(methods: unknown, now: number): boolean {
  if (!Array.isArray(methods)) return false
  return methods.some((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return false
    if (!('method' in entry) || !('timestamp' in entry)) return false
    return (
      (entry.method === 'password' || entry.method === 'oauth') &&
      typeof entry.timestamp === 'number' &&
      Number.isSafeInteger(entry.timestamp) &&
      entry.timestamp <= now &&
      now - entry.timestamp <= 300
    )
  })
}

function errorResponse(status: number, code: string) {
  return Response.json(
    { code },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function deleteAccount(
  request: Request,
  dependencies: DeleteAccountDependencies,
) {
  if (request.method !== 'POST') return errorResponse(405, 'method_not_allowed')
  const token = /^Bearer ([^\s]+)$/i.exec(
    request.headers.get('Authorization') ?? '',
  )?.[1]
  if (!token) return errorResponse(401, 'authentication_required')
  try {
    const identity = await dependencies.verifyIdentity(token)
    if (!identity) return errorResponse(401, 'authentication_required')
    if (!isRecentSignIn(identity.authenticationMethods, dependencies.now()))
      return errorResponse(403, 'recent_sign_in_required')

    // The request body cannot select a deletion target. Require an explicit confirmation.
    const body: unknown = await request.json().catch(() => null)
    if (
      typeof body !== 'object' ||
      body === null ||
      Object.keys(body).length !== 1 ||
      !('confirm' in body) ||
      body.confirm !== true
    )
      return errorResponse(400, 'confirmation_required')

    await dependencies.hardDelete(identity.id)
    return new Response(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch {
    return errorResponse(503, 'deletion_unconfirmed')
  }
}
