import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { authRedirectOptions } from '../src/services/supabase/auth-redirect.ts'
import {
  authIssue,
  readEmailLink,
} from '../src/services/supabase/auth-validation.ts'
import { startGoogle } from '../src/services/supabase/google-auth.ts'

const project = 'https://fixture.supabase.co'
const email = 'test@example.test'
const lan = 'http://192.168.0.101:4173'

test('auth redirects are pinned to the current origin and fixed callback route', () => {
  for (const origin of [
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://[::1]:4173',
    lan,
    'http://pohudel.local:4173',
    'https://pohudel.example',
  ]) {
    const callback = origin + '/auth/callback'
    assert.deepEqual(authRedirectOptions(origin, origin + '/'), {
      email: { emailRedirectTo: callback },
      redirect: { redirectTo: callback },
    })
    assert.equal(authRedirectOptions(origin, '').redirect.redirectTo, callback)
  }
  for (const invalid of [
    'https://external.example',
    'http://localhost:5173',
    lan + '/auth/callback',
    lan + '/foo/..',
    lan + '?',
    lan + '#',
    'http://guest@192.168.0.101:4173',
    '//192.168.0.101:4173',
    'javascript:alert(1)',
  ]) {
    assert.throws(
      () => authRedirectOptions(lan, invalid),
      (issue) => authIssue(issue) === 'auth.invalidOrigin',
    )
  }
  assert.throws(() => authRedirectOptions('http://pohudel.example'))
})

test('Supabase SDK receives the LAN callback for confirmation, resend, recovery and Google PKCE', async () => {
  const callback = lan + '/auth/callback'
  const requests: [string, string | null][] = []
  const { auth } = createClient(project, 'fixture-key', {
    auth: {
      flowType: 'pkce',
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
    global: {
      fetch: async (input) => {
        const url = new URL(String(input))
        assert.equal(url.origin, project)
        requests.push([url.pathname, url.searchParams.get('redirect_to')])
        return Response.json({})
      },
    },
  })
  const options = authRedirectOptions(lan)
  await auth.signUp({ email, password: 'fixture-only', options: options.email })
  assert.equal(
    (await auth.resend({ type: 'signup', email, options: options.email }))
      .error,
    null,
  )
  assert.equal(
    (await auth.resetPasswordForEmail(email, options.redirect)).error,
    null,
  )
  assert.deepEqual(requests, [
    ['/auth/v1/signup', callback],
    ['/auth/v1/resend', callback],
    ['/auth/v1/recover', callback],
  ])
  const authorize = new URL(
    await startGoogle(auth, project, options.redirect.redirectTo, '/diary', {
      setItem() {},
    }),
  )
  assert.equal(authorize.searchParams.get('redirect_to'), callback)
  assert.equal(authorize.searchParams.get('code_challenge_method'), 's256')
  assert.ok(authorize.searchParams.get('code_challenge'))

  for (const type of ['email', 'recovery'] as const) {
    const link = new URL(
      callback + '?token_hash=fixture_token_hash&type=' + type,
    )
    assert.deepEqual(readEmailLink(link.search), {
      tokenHash: 'fixture_token_hash',
      kind: type,
    })
  }
})
