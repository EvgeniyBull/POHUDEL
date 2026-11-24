import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAccount } from '../../app/account-context'
import { paths } from '../../app/routes'
import { PageHeader } from '../../components/shared/PageHeader'
import { Card } from '../../components/ui/Card'
import { useLocale } from '../../i18n/useLocale'
import {
  authIssue,
  passwordIssue,
  passwordMinimum,
  safeNextPath,
  validEmail,
} from '../../services/supabase/auth-validation'
import { supabase, supabaseProject } from '../../services/supabase/client'
import { startGoogle } from '../../services/supabase/google-auth'
import {
  clearRecoveryGrant,
  EmailCallback,
  recoveryAllowed,
} from './EmailCallback'
import { PasswordField } from './PasswordField'

function emailRedirect() {
  return new URL(paths.callback, window.location.origin).href
}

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
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const reset = mode === 'reset'
  const login = mode === 'login'
  const password = mode !== 'forgot'
  const newPassword = mode === 'register' || reset
  const eligible = account.kind === 'verified' && recoveryAllowed(account.id)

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
          emailRedirect(),
          next,
          window.sessionStorage,
        )
        window.location.assign(url)
        return
      }
    } catch (issue) {
      setError(
        authIssue(issue) === 'auth.network'
          ? 'auth.network'
          : 'auth.googleFailed',
      )
    }
    working.current = false
    setGooglePending(false)
  }

  async function submit(event: FormEvent<HTMLFormElement>, resend: boolean) {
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
        : resend
          ? null
          : reset && !eligible
            ? 'auth.linkInvalid'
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
      if (resend) {
        const { error } = await auth.resend({
          type: 'signup',
          email: address,
          options: { emailRedirectTo: emailRedirect() },
        })
        if (error) throw error
        setStatus('auth.confirmationSent')
      } else if (login) {
        const { error } = await auth.signInWithPassword({
          email: address,
          password: value,
        })
        if (error) throw error
        await navigate(next, { replace: true })
      } else if (mode === 'register') {
        const { data, error } = await auth.signUp({
          email: address,
          password: value,
          options: { emailRedirectTo: emailRedirect() },
        })
        if (error) throw error
        if (data.session) await navigate(next, { replace: true })
        else setStatus('auth.confirmationSent')
      } else if (mode === 'forgot') {
        const { error } = await auth.resetPasswordForEmail(address, {
          redirectTo: emailRedirect(),
        })
        if (error) throw error
        setStatus('auth.recoverySent')
      } else {
        // Check the verified recovery identity again immediately before updating.
        const {
          data: { user },
          error: check,
        } = await auth.getUser()
        if (check) throw check
        if (!user || !recoveryAllowed(user.id)) {
          setError('auth.linkInvalid')
          return
        }
        const { error } = await auth.updateUser({ password: value })
        if (error) throw error
        clearRecoveryGrant()
        setStatus('auth.passwordUpdated')
      }
      if (password) form.reset()
    } catch (issue) {
      setError(authIssue(issue))
    } finally {
      working.current = false
      setPending(false)
    }
  }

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
          <p role="status">{t('auth.checkingLink')}</p>
        ) : (
          <>
            <p role="alert" className="form-error">
              {t('auth.linkInvalid')}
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
      onSubmit={(event) => {
        const intent = (event.nativeEvent as SubmitEvent).submitter
        void submit(event, intent?.getAttribute('value') === 'resend')
      }}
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
        {password && <PasswordField existing={login} />}
        {newPassword && (
          <>
            <PasswordField name="confirmation" confirmation />
            <p className="field-hint">
              {t('auth.weakPassword', { count: passwordMinimum })}
            </p>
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
            {t(pending ? 'common.saving' : `auth.${mode}`)}
          </button>
          {(mode === 'register' || error === 'auth.verificationRequired') && (
            <button
              className="action action-secondary"
              type="submit"
              value="resend"
            >
              {t('auth.resend')}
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
              {t('auth.login')}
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
        {mode !== 'reset' && (
          <div className="form-actions">
            <Link to={paths.home} className="text-link">
              {t('id' in account ? 'auth.openApp' : 'auth.guestContinue')}
            </Link>
          </div>
        )}
      </Card>
    </main>
  )
}
