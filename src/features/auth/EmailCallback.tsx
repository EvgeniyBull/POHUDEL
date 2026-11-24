import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { paths } from '../../app/routes'
import { useLocale } from '../../i18n/useLocale'
import {
  isTransientAuthIssue,
  readEmailLink,
} from '../../services/supabase/auth-validation'
import { supabase } from '../../services/supabase/client'

let recoveryGrant: { id: string; until: number } | undefined

export function recoveryAllowed(id: string) {
  return recoveryGrant?.id === id && recoveryGrant.until > Date.now()
}

export function clearRecoveryGrant() {
  recoveryGrant = undefined
}

export function EmailCallback() {
  const { t } = useLocale()
  const navigate = useNavigate()
  const request = useRef<Promise<
    'verified' | 'recovery' | 'link' | 'network'
  > | null>(null)
  const [state, setState] = useState<
    'pending' | 'verified' | 'link' | 'network'
  >('pending')
  useEffect(() => {
    let active = true
    request.current ??= issue()
    void request.current.then((result) => {
      if (!active) return
      if (result === 'recovery') void navigate(paths.reset, { replace: true })
      else setState(result)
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
          {t(state === 'link' ? 'auth.linkInvalid' : 'auth.network')}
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

async function issue() {
  const details = readEmailLink(window.location.search)
  // Remove credentials before any later navigation or UI handling.
  window.history.replaceState(window.history.state, '', paths.callback)
  if (!details || !supabase) return 'link'
  try {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: details.tokenHash,
      type: details.kind,
    })
    if (error) return isTransientAuthIssue(error) ? 'network' : 'link'
    if (!data.session || !data.user) return 'link'
    if (details.kind === 'recovery') {
      recoveryGrant = { id: data.user.id, until: Date.now() + 15 * 60_000 }
      return 'recovery'
    }
    return 'verified'
  } catch (error) {
    return isTransientAuthIssue(error) ? 'network' : 'link'
  }
}
