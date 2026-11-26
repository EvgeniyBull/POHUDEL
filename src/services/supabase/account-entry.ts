export const signupMarkerKey = 'pohudel_email_signup'

export type PendingSignup = { id: string; marker: string }

export function signupProof(
  user: {
    id: string
    email_confirmed_at?: string
    user_metadata?: Record<string, unknown>
  } | null,
  marker: string,
): PendingSignup | undefined {
  if (
    user &&
    !user.email_confirmed_at &&
    user.user_metadata?.[signupMarkerKey] === marker
  )
    return { id: user.id, marker }
}

export function newEmailSignup(
  user: {
    id: string
    email_confirmed_at?: string
    user_metadata?: Record<string, unknown>
  },
  pending?: PendingSignup,
) {
  return (
    !!pending &&
    user.id === pending.id &&
    !!user.email_confirmed_at &&
    user.user_metadata?.[signupMarkerKey] === pending.marker
  )
}

export function guestOfferOnEntry(
  state: unknown,
  verifiedId: string | undefined,
) {
  return (
    !!verifiedId &&
    !!state &&
    typeof state === 'object' &&
    'newEmailSignup' in state &&
    state.newEmailSignup === verifiedId
  )
}

const guestModeKey = 'pohudel.guest-selected'

export function requiresWelcome(account: string, selected: boolean) {
  return !selected && (account === 'guest' || account === 'expired')
}

export function guestModeSelected(storage: Pick<Storage, 'getItem'>) {
  try {
    return storage.getItem(guestModeKey) === 'yes'
  } catch {
    return false
  }
}

export function setGuestMode(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  selected: boolean,
) {
  try {
    if (selected) storage.setItem(guestModeKey, 'yes')
    else storage.removeItem(guestModeKey)
  } catch {
    // The active tab still honors the user's explicit choice.
  }
}
