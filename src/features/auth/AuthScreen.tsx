import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAccount, useGuestAccess } from '../../app/account-context'
import { paths } from '../../app/routes'
import { PageHeader } from '../../components/shared/PageHeader'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import {
  authIssue,
  passwordIssue,
  passwordMinimum,
  reportAuthFailure,
  safeNextPath,
  validEmail,
} from '../../services/supabase/auth-validation'
import { authRedirectOptions } from '../../services/supabase/auth-redirect'
import { supabase, supabaseProject } from '../../services/supabase/client'
import { startGoogle } from '../../services/supabase/google-auth'
import {
  signupMarkerKey,
  signupProof,
} from '../../services/supabase/account-entry'
import { createRecordId } from '../../utils/record-id'
import {
  classifiedSignup,
  confirmSignupSession,
  nextEmailAttempt,
  readPendingEmail,
  recoveryAllowed,
  recoveryDeadline,
  requestEmailCode,
  saveRecoveredPassword,
  writePendingEmail,
} from '../../services/supabase/email-otp'
import type { PendingEmail } from '../../services/supabase/email-otp'
import { EmailCallback } from './EmailCallback'
import { EmailCodeForm } from './EmailCodeForm'
import { PasswordField } from './PasswordField'

function AuthForm({
  mode,
}: {
  mode: 'login' | 'register' | 'forgot' | 'reset'
}) {
  const { t } = useLocale()
  const account = useAccount()
  const navigate = useNavigate()
  const { search } = useLocation()
  const next = safeNextPath(new URLSearchParams(search).get('next'))
  const working = useRef(false)
  const [pending, setPending] = useState(false)
  const [googlePending, setGooglePending] = useState(false)
  const otpMode = mode === 'register' || mode === 'forgot' ? mode : undefined
  const [verification, setVerification] = useState(() => {
    try {
      return otpMode && supabaseProject
        ? readPendingEmail(window.sessionStorage, supabaseProject, otpMode)
        : null
    } catch {
      return null
    }
  })
  const [email, setEmail] = useState(verification?.email ?? '')
  const [confirmed, setConfirmed] = useState<{
    id: string
    offerGuestImport: boolean
  }>()
  const [recoveryExpired, setRecoveryExpired] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const reset = mode === 'reset'
  const login = mode === 'login'
  const password = mode !== 'forgot'
  const newPassword = mode === 'register' || reset
  const owner = account.kind === 'verified' ? account.id : undefined
  const eligible =
    !recoveryExpired && owner !== undefined && recoveryAllowed(owner)

  useEffect(() => {
    const expiresAt = reset ? recoveryDeadline(owner) : undefined
    if (expiresAt === undefined) return
    const check = () => {
      if (Date.now() >= expiresAt) setRecoveryExpired(true)
    }
    const timer = window.setTimeout(check, Math.max(0, expiresAt - Date.now()))
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [reset, owner])

  function updateVerification(value: PendingEmail | null) {
    if (!otpMode || !supabaseProject) return
    setVerification(value)
    try {
      writePendingEmail(window.sessionStorage, supabaseProject, otpMode, value)
    } catch {
      // Keep the mounted form usable if access to sessionStorage is denied.
    }
  }

  function completeVerification(id: string, offerGuestImport = false) {
    updateVerification(null)
    if (mode === 'forgot') void navigate(paths.reset, { replace: true })
    else setConfirmed({ id, offerGuestImport })
  }

  function continueUnconfirmed() {
    const address = email.trim()
    if (!validEmail(address)) {
      setError('auth.emailInvalid')
      return
    }
    const value = nextEmailAttempt(address, 0)
    if (mode === 'register') {
      setError('')
      updateVerification(value)
    } else if (supabaseProject) {
      try {
        writePendingEmail(
          window.sessionStorage,
          supabaseProject,
          'register',
          value,
        )
      } catch {
        // The registration form still offers manual code entry.
      }
      void navigate(paths.register + search)
    }
  }

  useEffect(() => {
    if (!googlePending) return
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) {
        working.current = false
        setGooglePending(false)
      }
    }
    window.addEventListener('pageshow', resume)
    return () => window.removeEventListener('pageshow', resume)
  }, [googlePending])

  async function google() {
    if (!supabase || !supabaseProject || working.current) return
    working.current = true
    setGooglePending(true)
    setError('')
    setStatus('')
    try {
      if (!navigator.onLine) {
        setError('auth.network')
      } else {
        const url = await startGoogle(
          supabase.auth,
          supabaseProject,
          authRedirectOptions(window.location.origin).redirect.redirectTo,
          next,
          window.sessionStorage,
        )
        window.location.assign(url)
        return
      }
    } catch (issue) {
      const message = authIssue(issue)
      setError(
        message === 'auth.network' || message === 'auth.invalidOrigin'
          ? message
          : 'auth.googleFailed',
      )
    }
    working.current = false
    setGooglePending(false)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || working.current) return
    const form = event.currentTarget
    const data = new FormData(form)
    const address = email.trim()
    const value = String(data.get('password') ?? '')
    const confirmation = String(data.get('confirmation') ?? '')
    const validation =
      !reset && !validEmail(address)
        ? 'auth.emailInvalid'
        : reset && !eligible
          ? 'auth.recoveryExpired'
          : newPassword
            ? passwordIssue(value, confirmation)
            : login && !value
              ? 'auth.passwordRequired'
              : null
    setStatus('')
    setError(validation ?? '')
    if (validation) return
    working.current = true
    setPending(true)
    const auth = supabase.auth
    try {
      if (login) {
        const { error } = await auth.signInWithPassword({
          email: address,
          password: value,
        })
        if (error) throw error
        await navigate(next, { replace: true })
      } else if (mode === 'register') {
        const marker = createRecordId()
        const response = await auth.signUp({
          email: address,
          password: value,
          options: {
            ...authRedirectOptions(window.location.origin).email,
            data: { [signupMarkerKey]: marker },
          },
        })
        const result = classifiedSignup(response)
        if (result.kind === 'pending')
          updateVerification({
            ...nextEmailAttempt(address),
            signup: signupProof(response.data.user, marker),
          })
        else
          completeVerification(
            await confirmSignupSession(auth, result.session, result.userId),
          )
      } else if (mode === 'forgot') {
        await requestEmailCode(auth, mode, address, window.location.origin)
        updateVerification(nextEmailAttempt(address))
      } else {
        await saveRecoveredPassword(auth, value)
        setStatus('auth.passwordUpdated')
      }
      if (password) form.reset()
    } catch (issue) {
      reportAuthFailure(mode, issue)
      setError(
        authIssue(
          issue,
          mode === 'register'
            ? 'register'
            : mode === 'forgot'
              ? 'send'
              : undefined,
        ),
      )
    } finally {
      working.current = false
      setPending(false)
    }
  }

  if (confirmed)
    return (
      <div className="data-form">
        {account.kind === 'verified' && account.id === confirmed.id ? (
          <>
            <p role="status">{t('auth.verified')}</p>
            <Link
              to={next}
              replace
              className="action"
              state={
                confirmed.offerGuestImport
                  ? { newEmailSignup: confirmed.id }
                  : undefined
              }
            >
              {t('auth.openApp')}
            </Link>
          </>
        ) : account.kind === 'loading' ? (
          <p role="status">{t('auth.checkingSession')}</p>
        ) : (
          <>
            <p role="alert" className="form-error">
              {t('auth.sessionUnverified')}
            </p>
            <Link to={paths.login + search} className="action">
              {t('auth.login')}
            </Link>
          </>
        )}
      </div>
    )

  if (otpMode && verification)
    return (
      <EmailCodeForm
        mode={otpMode}
        pending={verification}
        onPending={updateVerification}
        onVerified={completeVerification}
        onChangeEmail={() => updateVerification(null)}
      />
    )

  if (status === 'auth.passwordUpdated')
    return (
      <div className="data-form">
        <p role="status">{t(status)}</p>
        <Link className="action" to={paths.home}>
          {t('auth.openApp')}
        </Link>
      </div>
    )
  if (reset && !eligible)
    return (
      <div className="data-form">
        {account.kind === 'loading' ? (
          <p role="status">{t('auth.checkingSession')}</p>
        ) : (
          <>
            <p role="alert" className="form-error">
              {t('auth.recoveryExpired')}
            </p>
            <Link className="action action-secondary" to={paths.forgot}>
              {t('auth.forgot')}
            </Link>
          </>
        )}
      </div>
    )
  return (
    <form
      className="data-form"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <fieldset
        disabled={pending || googlePending}
        className="form-body data-form"
      >
        {!reset && (
          <label className="form-field">
            <span>{t('auth.email')}</span>
            <input
              type="email"
              name="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </label>
        )}
        {password && <PasswordField existing={login} newPassword={reset} />}
        {newPassword && (
          <>
            <PasswordField name="confirmation" confirmation />
            {passwordMinimum !== undefined && (
              <p className="field-hint">
                {t('auth.weakPassword', { count: passwordMinimum })}
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="form-error">
            {t(error, { count: passwordMinimum })}
          </p>
        )}
        {status && <p role="status">{t(status)}</p>}
        <div className="form-actions">
          <button className="action" type="submit">
            {t(
              pending
                ? 'common.saving'
                : mode === 'forgot'
                  ? 'auth.requestRecovery'
                  : mode === 'reset'
                    ? 'auth.savePassword'
                    : `auth.${mode}`,
            )}
          </button>
          {(mode === 'register' ||
            (login && error === 'auth.verificationRequired')) && (
            <button
              className="action action-secondary"
              type="button"
              onClick={continueUnconfirmed}
            >
              {t('auth.haveCode')}
            </button>
          )}
        </div>
        {(login || mode === 'register') && (
          <button
            type="button"
            className="action google-auth"
            onClick={() => void google()}
          >
            <img src="/icons/google-g.png" alt="" width="18" height="18" />
            {t(googlePending ? 'auth.googlePending' : 'auth.google')}
          </button>
        )}
      </fieldset>
      <div className="form-actions">
        {login ? (
          <>
            <Link to={paths.register + search} className="text-link">
              {t('auth.register')}
            </Link>
            <Link to={paths.forgot} className="text-link">
              {t('auth.forgot')}
            </Link>
          </>
        ) : (
          !reset && (
            <Link to={paths.login + search} className="text-link">
              {t(
                mode === 'register' ? 'auth.alreadyHaveAccount' : 'auth.login',
              )}
            </Link>
          )
        )}
      </div>
    </form>
  )
}

export function Component() {
  const { t } = useLocale()
  const account = useAccount()
  const enterGuest = useGuestAccess()
  const { pathname } = useLocation()
  const mode =
    pathname === paths.register
      ? 'register'
      : pathname === paths.forgot
        ? 'forgot'
        : pathname === paths.reset
          ? 'reset'
          : pathname === paths.callback
            ? 'callback'
            : 'login'
  return (
    <main className="setup-content">
      <Link
        to={paths.home}
        className="brand setup-brand"
        aria-label={t('common.brandHome')}
      >
        <img src="/icons/brand-128.png" width="42" height="42" alt="" />
        <span>POHUDEL</span>
      </Link>
      <PageHeader
        title={t(`auth.${mode}`)}
        description={t('profile.account')}
      />
      <Card className="form-card">
        {mode === 'callback' ? (
          <EmailCallback />
        ) : !supabase ? (
          <p>{t('auth.unavailable')}</p>
        ) : (
          <AuthForm key={mode} mode={mode} />
        )}
        {mode !== 'reset' &&
          !(mode === 'register' && account.kind === 'verified') && (
            <div className="form-actions">
              <Link
                to={paths.home}
                className="text-link"
                onClick={() => {
                  if (!('id' in account)) enterGuest()
                }}
              >
                {t('id' in account ? 'auth.openApp' : 'auth.guestContinue')}
              </Link>
            </div>
          )}
      </Card>
    </main>
  )
}
