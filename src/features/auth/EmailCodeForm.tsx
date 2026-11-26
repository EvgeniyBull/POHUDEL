import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useLocale } from '../../i18n/useLocale'
import {
  authIssue,
  reportAuthFailure,
} from '../../services/supabase/auth-validation'
import { supabase } from '../../services/supabase/client'
import {
  emailCode,
  nextEmailAttempt,
  requestEmailCode,
  secondsUntilRetry,
  validEmailCode,
  verifyEmailCode,
} from '../../services/supabase/email-otp'
import type {
  EmailOtpMode,
  PendingEmail,
} from '../../services/supabase/email-otp'

export function EmailCodeForm({
  mode,
  pending,
  onPending,
  onVerified,
  onChangeEmail,
}: {
  mode: EmailOtpMode
  pending: PendingEmail
  onPending: (pending: PendingEmail) => void
  onVerified: (id: string, offerGuestImport: boolean) => void
  onChangeEmail: () => void
}) {
  const { t } = useLocale()
  const [now, setNow] = useState(Date.now)
  const [action, setAction] = useState<'verify' | 'resend'>()
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState(false)
  const inFlight = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const remaining = secondsUntilRetry(pending.retryAt, now)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = setInterval(tick, 1000)
    window.addEventListener('pageshow', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pageshow', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || inFlight.current) return
    const form = event.currentTarget
    const token = emailCode(String(new FormData(form).get('code') ?? ''))
    if (!validEmailCode(token)) {
      setError('auth.codeInvalid')
      return
    }
    inFlight.current = true
    setAction('verify')
    setError('')
    setAccepted(false)
    try {
      const result = await verifyEmailCode(
        supabase.auth,
        mode,
        pending.email,
        token,
        pending.signup,
      )
      onVerified(result.id, result.offerGuestImport)
      form.reset()
    } catch (issue) {
      reportAuthFailure('verify-code', issue)
      setError(authIssue(issue, 'otp'))
    } finally {
      inFlight.current = false
      setAction(undefined)
    }
  }

  async function resend() {
    if (!supabase || inFlight.current || secondsUntilRetry(pending.retryAt))
      return
    inFlight.current = true
    setAction('resend')
    setError('')
    setAccepted(false)
    try {
      await requestEmailCode(
        supabase.auth,
        mode,
        pending.email,
        window.location.origin,
      )
      onPending({ ...nextEmailAttempt(pending.email), signup: pending.signup })
      setNow(Date.now())
      setAccepted(true)
    } catch (issue) {
      reportAuthFailure('request-code', issue)
      const key = authIssue(issue, 'send')
      if (key === 'auth.rateLimited') {
        onPending({
          ...nextEmailAttempt(pending.email),
          signup: pending.signup,
        })
        setNow(Date.now())
      }
      setError(key)
    } finally {
      inFlight.current = false
      setAction(undefined)
    }
  }

  return (
    <form
      className="data-form"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <h2 ref={heading} tabIndex={-1}>
        {t(mode === 'register' ? 'auth.verifyEmail' : 'auth.verifyRecovery')}
      </h2>
      <p id="email-code-hint" className="field-hint email-code-hint">
        {t(
          mode === 'register' ? 'auth.signupCodeHint' : 'auth.recoveryCodeHint',
          { email: pending.email },
        )}
      </p>
      <fieldset className="form-body data-form" disabled={!!action}>
        <label className="form-field">
          <span>{t('auth.code')}</span>
          <input
            className="email-code"
            type="text"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            spellCheck={false}
            autoCapitalize="none"
            aria-describedby="email-code-hint"
            aria-invalid={
              error === 'auth.codeInvalid' || error === 'auth.codeExpired'
            }
            required
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {t(error)}
          </p>
        )}
        {accepted && <p role="status">{t('auth.codeRequestAccepted')}</p>}
        <div className="form-actions">
          <button className="action" type="submit">
            {t(action === 'verify' ? 'auth.checkingCode' : 'auth.verifyCode')}
          </button>
          <button
            className="action action-secondary"
            type="button"
            onClick={() => void resend()}
            disabled={remaining > 0}
          >
            {t(
              action === 'resend'
                ? 'common.saving'
                : remaining
                  ? 'auth.resendCountdown'
                  : 'auth.resendCode',
              { count: remaining },
            )}
          </button>
          <button className="text-link" type="button" onClick={onChangeEmail}>
            {t('auth.changeEmail')}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
