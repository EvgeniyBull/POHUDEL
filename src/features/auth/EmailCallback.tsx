import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { paths } from '../../app/routes'
import { useLocale } from '../../i18n/useLocale'
import {
  isTransientAuthIssue,
  readEmailLink,
} from '../../services/supabase/auth-validation'
import { supabase } from '../../services/supabase/client'
import { grantPasswordRecovery } from '../../services/supabase/email-otp'
import {
  readOAuthReturn,
  redeemAuthCode,
  takeGoogleReturn,
} from '../../services/supabase/google-auth'

type CallbackResult =
  | { kind: 'google'; next: string }
  | {
      kind:
        | 'verified'
        | 'recovery'
        | 'link'
        | 'network'
        | 'cancelled'
        | 'googleFailed'
        | 'unavailable'
    }

export function EmailCallback() {
  const { t } = useLocale()
  const navigate = useNavigate()
  const request = useRef<Promise<CallbackResult> | null>(null)
  const [state, setState] = useState<
    | 'pending'
    | 'verified'
    | 'link'
    | 'network'
    | 'cancelled'
    | 'googleFailed'
    | 'unavailable'
  >('pending')
  useEffect(() => {
    let active = true
    request.current ??= issue()
    void request.current.then((result) => {
      if (!active) return
      if (result.kind === 'recovery')
        void navigate(paths.reset, { replace: true })
      else if (result.kind === 'google')
        void navigate(result.next, { replace: true })
      else setState(result.kind)
    })
    return () => {
      active = false
    }
  }, [navigate])
  return (
    <div className="data-form">
      {state === 'pending' || state === 'verified' ? (
        <p role="status">
          {t(state === 'pending' ? 'auth.checkingLink' : 'auth.verified')}
        </p>
      ) : (
        <p role="alert" className="form-error">
          {t(
            state === 'link'
              ? 'auth.linkInvalid'
              : state === 'cancelled'
                ? 'auth.googleCancelled'
                : `auth.${state}`,
          )}
        </p>
      )}
      {state === 'verified' ? (
        <Link to={paths.home} className="action">
          {t('auth.openApp')}
        </Link>
      ) : (
        state !== 'pending' && (
          <div className="form-actions">
            <Link to={paths.forgot} className="action action-secondary">
              {t('auth.forgot')}
            </Link>
            <Link to={paths.login} className="action action-secondary">
              {t('auth.login')}
            </Link>
          </div>
        )
      )}
    </div>
  )
}

async function issue(): Promise<CallbackResult> {
  const details = readEmailLink(window.location.search)
  const oauth = readOAuthReturn(window.location.search, window.location.hash)
  // Remove credentials before any later navigation or UI handling.
  window.history.replaceState(window.history.state, '', paths.callback)
  if (!supabase) return { kind: 'unavailable' }
  if (oauth.kind === 'code') {
    let next: string | null = null
    try {
      next = takeGoogleReturn(window.sessionStorage)
    } catch {
      // The SDK still verifies the code if the optional return path is unavailable.
    }
    const result = await redeemAuthCode(supabase.auth, oauth)
    if (result.kind === 'recovery') {
      try {
        const { data, error } = await supabase.auth.getSession()
        return !error &&
          data.session &&
          grantPasswordRecovery(data.session, result.userId)
          ? { kind: 'recovery' }
          : { kind: 'link' }
      } catch (error) {
        return { kind: isTransientAuthIssue(error) ? 'network' : 'link' }
      }
    }
    if (result.kind === 'signedIn')
      return next ? { kind: 'google', next } : { kind: 'verified' }
    return {
      kind:
        result.kind === 'network' ? 'network' : next ? 'googleFailed' : 'link',
    }
  }
  if (oauth.kind === 'cancelled') return { kind: 'cancelled' }
  if (oauth.kind === 'failed') return { kind: 'googleFailed' }
  if (!details) return { kind: 'link' }
  try {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: details.tokenHash,
      type: details.kind,
    })
    if (error) return { kind: isTransientAuthIssue(error) ? 'network' : 'link' }
    if (!data.session || !data.user || data.user.is_anonymous)
      return { kind: 'link' }
    if (details.kind === 'recovery') {
      return grantPasswordRecovery(data.session, data.user.id)
        ? { kind: 'recovery' }
        : { kind: 'link' }
    }
    return { kind: 'verified' }
  } catch (error) {
    return { kind: isTransientAuthIssue(error) ? 'network' : 'link' }
  }
}
