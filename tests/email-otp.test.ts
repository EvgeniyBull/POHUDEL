import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import type { AuthResponse, Session, User } from '@supabase/supabase-js'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import { authIssue } from '../src/services/supabase/auth-validation.ts'
import {
  classifiedSignup,
  clearRecoveryGrant,
  emailCode,
  grantPasswordRecovery,
  nextEmailAttempt,
  readPendingEmail,
  recoveryAllowed,
  requestEmailCode,
  saveRecoveredPassword,
  secondsUntilRetry,
  validEmailCode,
  verifyEmailCode,
  writePendingEmail,
} from '../src/services/supabase/email-otp.ts'
import { translations } from '../src/i18n/index.ts'

const project = 'https://fixture.supabase.co'
const origin = 'http://192.168.0.101:4173'
const email = 'signup@example.test'
const token = '01234567'
const password = 'disposable-fixture-password'
const user: User = {
  id: '76f328c2-37f4-41a7-a2ee-03d9550d2512',
  aud: 'authenticated',
  email,
  email_confirmed_at: '2026-11-24T12:00:00Z',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-11-24T12:00:00Z',
}

function session(sessionId = 'fixture-session'): Session {
  return {
    access_token:
      'header.' +
      btoa(JSON.stringify({ session_id: sessionId })) +
      '.signature',
    refresh_token: 'fixture-refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  }
}

test('a signup response without a session opens verification, while signup errors remain errors', () => {
  const unconfirmed = { ...user, email_confirmed_at: undefined }
  assert.deepEqual(
    classifiedSignup({
      data: { user: unconfirmed, session: null },
      error: null,
    }),
    { kind: 'pending' },
  )
  const failure = { code: 'user_already_exists' }
  assert.throws(() =>
    classifiedSignup({
      data: { user: null, session: null },
      error: failure,
    } as AuthResponse),
  )
  assert.equal(authIssue(failure, 'register'), 'auth.registrationUnavailable')
  assert.equal(
    authIssue({ code: 'email_not_confirmed' }),
    'auth.verificationRequired',
  )
})

test('pending address and cooldown survive reload and a suspended iPhone page without storing credentials', () => {
  const values = new Map<string, string>()
  const storage = {
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key)
    },
  }
  const now = 12_000
  const pending = nextEmailAttempt(email, 60, now)
  const extra = { ...pending, token, password }
  writePendingEmail(storage, project, 'register', extra)
  assert.deepEqual(readPendingEmail(storage, project, 'register', now + 1000), {
    ...pending,
    signup: undefined,
  })
  assert.equal(readPendingEmail(storage, project, 'forgot', now), null)
  assert.equal(
    readPendingEmail(storage, 'https://other.test', 'register', now),
    null,
  )
  assert.equal(secondsUntilRetry(pending.retryAt, now + 1000), 59)
  assert.equal(secondsUntilRetry(pending.retryAt, now + 80_000), 0)
  assert.deepEqual(
    Object.keys(JSON.parse([...values.values()][0] ?? '{}')).sort(),
    ['email', 'retryAt', 'startedAt'],
  )
  assert.equal(
    readPendingEmail(storage, project, 'register', now + 24 * 60 * 60_000),
    null,
  )
  const signup = { id: user.id, marker: 'fixture-correlation' }
  writePendingEmail(storage, project, 'register', { ...pending, signup })
  assert.deepEqual(readPendingEmail(storage, project, 'register', now + 1000), {
    ...pending,
    signup,
  })
  writePendingEmail(storage, project, 'register', null)
  assert.equal(values.size, 0)
})

test('OTP requests use the SDK email/recovery types and only a verified session may update the password', async (t) => {
  t.after(clearRecoveryGrant)
  const calls: string[] = []
  let verifyType = 'email'
  let verificationFailure: string | undefined
  let sendFailure: string | undefined
  const fail = (code: string, status = 400) =>
    Response.json(
      { code, msg: 'fixture failure' },
      { status, headers: { 'x-supabase-api-version': '2024-01-01' } },
    )
  const { auth } = createClient(project, 'fixture-key', {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: 'pkce',
      persistSession: false,
    },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        calls.push(url.pathname)
        switch (url.pathname) {
          case '/auth/v1/signup':
            assert.equal(
              url.searchParams.get('redirect_to'),
              origin + '/auth/callback',
            )
            return Response.json({ ...user, email_confirmed_at: undefined })
          case '/auth/v1/resend':
          case '/auth/v1/recover':
            assert.equal(
              url.searchParams.get('redirect_to'),
              origin + '/auth/callback',
            )
            return sendFailure
              ? fail(
                  sendFailure,
                  sendFailure === 'over_email_send_rate_limit' ? 429 : 400,
                )
              : Response.json({})
          case '/auth/v1/verify': {
            const body: unknown = JSON.parse(String(init?.body))
            assert.deepEqual(body, {
              email,
              token,
              type: verifyType,
              gotrue_meta_security: {},
            })
            return verificationFailure
              ? fail(verificationFailure)
              : Response.json(session())
          }
          case '/auth/v1/user':
            if (init?.method === 'PUT')
              assert.equal(JSON.parse(String(init.body)).password, password)
            return Response.json(user)
          default:
            throw Error('Unexpected fixture route: ' + url.pathname)
        }
      },
    },
  })
  assert.deepEqual(
    classifiedSignup(
      await auth.signUp({
        email,
        password,
        options: { emailRedirectTo: origin + '/auth/callback' },
      }),
    ),
    { kind: 'pending' },
  )
  for (const [code, expected] of [
    ['validation_failed', 'auth.codeInvalid'],
    ['otp_expired', 'auth.codeExpired'],
  ] as const) {
    verificationFailure = code
    await assert.rejects(
      verifyEmailCode(auth, 'register', email, token),
      (issue) => authIssue(issue, 'otp') === expected,
    )
  }
  verificationFailure = undefined
  assert.deepEqual(await verifyEmailCode(auth, 'register', email, token), {
    id: user.id,
    offerGuestImport: false,
  })
  assert.equal((await auth.getSession()).data.session?.user.id, user.id)
  assert.equal(recoveryAllowed(), false)
  await assert.rejects(
    saveRecoveredPassword(auth, password),
    (issue) => authIssue(issue) === 'auth.recoveryExpired',
  )

  sendFailure = 'email_address_not_authorized'
  await assert.rejects(
    requestEmailCode(auth, 'register', email, origin),
    (issue) => authIssue(issue, 'send') === 'auth.emailRestricted',
  )
  sendFailure = 'over_email_send_rate_limit'
  await assert.rejects(
    requestEmailCode(auth, 'register', email, origin),
    (issue) => authIssue(issue, 'send') === 'auth.rateLimited',
  )
  sendFailure = 'user_not_found'
  await requestEmailCode(auth, 'forgot', email, origin)
  sendFailure = undefined
  await requestEmailCode(auth, 'forgot', email, origin)
  verifyType = 'recovery'
  assert.deepEqual(await verifyEmailCode(auth, 'forgot', email, token), {
    id: user.id,
    offerGuestImport: false,
  })
  assert.equal(recoveryAllowed(user.id), true)
  assert.equal(recoveryAllowed('an-unrelated-account'), false)
  await saveRecoveredPassword(auth, password)
  assert.equal(recoveryAllowed(), false)
  assert.equal(calls.filter((path) => path === '/auth/v1/signup').length, 1)
  assert.equal(calls.filter((path) => path === '/auth/v1/resend').length, 2)
  const account = IndexedDbNutritionRepository.forAccount(user.id, project)
  const guest = new IndexedDbNutritionRepository(
    'otp-test-guest-' + crypto.randomUUID(),
  )
  t.after(() => Promise.all([account.deleteDatabase(), guest.deleteDatabase()]))
  await guest.saveWeight({ day: '2026-11-24', weightKg: 70 })
  assert.ok(account.diaryJournal)
  assert.deepEqual(await account.listWeights(), [])
  assert.equal((await guest.listWeights())[0]?.weightKg, 70)

  // Safari on a LAN HTTP origin exposes getRandomValues, but not randomUUID.
  const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: undefined,
  })
  t.after(() => {
    Reflect.deleteProperty(crypto, 'randomUUID')
    if (original) Object.defineProperty(crypto, 'randomUUID', original)
  })
  await account.saveProfile(
    {
      sex: 'male',
      age: 30,
      heightCm: 175,
      weightKg: 80,
      activity: 'light',
      goal: 'maintenance',
      weeklyRateKg: 0,
      targetPreference: 'standard',
    },
    null,
    { mode: 'automatic' },
  )
  assert.equal((await account.getSettings())?.goals?.history.length, 1)
  assert.equal((await account.diaryJournal.snapshot()).count, 2)
  assert.equal(await guest.getSettings(), undefined)
})

test('a recovery grant expires and cannot be reused by another session of the same account', async (t) => {
  t.after(clearRecoveryGrant)
  assert.ok(grantPasswordRecovery(session(), user.id, 10))
  assert.equal(recoveryAllowed(user.id, 10 + 15 * 60_000), false)
  assert.ok(grantPasswordRecovery(session(), user.id))
  await assert.rejects(
    saveRecoveredPassword(
      {
        getSession: async () => ({
          data: { session: session('new-session') },
          error: null,
        }),
        getUser: async () => assert.fail('must refuse before reading user'),
        updateUser: async () => assert.fail('must refuse before updating'),
      },
      password,
    ),
    (issue) => authIssue(issue) === 'auth.recoveryExpired',
  )
})

test('numeric entry keeps leading zeroes, supports configurable length and has bilingual labels', () => {
  assert.equal(emailCode(' 01 234 567\n'), token)
  assert.ok(validEmailCode(token, 8))
  assert.ok(validEmailCode('0123456789'))
  assert.equal(validEmailCode(token, 6), false)
  assert.equal(validEmailCode('12345x'), false)
  assert.equal(translations.ru.auth.verifyEmail, 'Подтвердите почту')
  assert.equal(translations.en.auth.verifyEmail, 'Verify your email')
})
