import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  googleOptions,
  readOAuthReturn,
  redeemAuthCode,
  startGoogle,
  takeGoogleReturn,
} from '../src/services/supabase/google-auth.ts'

const project = 'https://example.supabase.co'
const callback = 'http://localhost:5173/auth/callback'
const flowId = 'a19654e1-a6b2-4140-ab95-b516587ada23'
const code = '11742d20-8eaf-4a5a-81a1-ad2ec2b5768a'

test('Google initiation requests only identity scopes and preserves an allowed destination', async () => {
  const map = new Map<string, string>()
  const storage = {
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
  const endpoint = `${project}/auth/v1/authorize?provider=google`
  const remote = {
    signInWithOAuth: async (options: ReturnType<typeof googleOptions>) => {
      assert.deepEqual(options, {
        provider: 'google',
        options: {
          redirectTo: callback,
          scopes: 'openid email profile',
          skipBrowserRedirect: true,
        },
      })
      return {
        data: { provider: 'google' as const, url: endpoint },
        error: null,
      }
    },
  }
  assert.equal(
    await startGoogle(
      remote,
      project,
      callback,
      '/diary?day=2026-11-24',
      storage,
    ),
    endpoint,
  )
  assert.equal(takeGoogleReturn(storage), '/diary?day=2026-11-24')
  assert.equal(takeGoogleReturn(storage), null)
  await assert.rejects(
    () =>
      startGoogle(
        {
          signInWithOAuth: async () => ({
            data: {
              provider: 'google',
              url: 'https://foreign.invalid/auth/v1/authorize?provider=google',
            },
            error: null,
          }),
        },
        project,
        callback,
        '/profile',
        storage,
      ),
    /Unexpected OAuth endpoint/,
  )
  await startGoogle(remote, project, callback, '//foreign.invalid', storage)
  assert.equal(takeGoogleReturn(storage), '/')
  await startGoogle(remote, project, callback, '/profile', storage)
  assert.equal(takeGoogleReturn(storage, Date.now() + 16 * 60_000), null)
})

test('OAuth callback validates the code and handles cancellation separately from email errors', () => {
  assert.deepEqual(readOAuthReturn(`?code=${code}&sb_flow_id=${flowId}`, ''), {
    kind: 'code',
    code,
    options: { flowId },
  })
  assert.equal(readOAuthReturn('?error=access_denied', '').kind, 'cancelled')
  assert.equal(readOAuthReturn('', '#error=server_error').kind, 'failed')
  assert.equal(
    readOAuthReturn('?error=access_denied&error_code=otp_expired', '').kind,
    'other',
  )
  assert.equal(readOAuthReturn(`?code=${code}&code=${code}`, '').kind, 'failed')
  assert.equal(
    readOAuthReturn(`?code=${code}&token_hash=${code}`, '').kind,
    'failed',
  )
  assert.equal(readOAuthReturn(`?sb_flow_id=${flowId}`, '').kind, 'failed')
})

test('PKCE exchange passes the flow id and rejects missing or anonymous sessions', async () => {
  const details = readOAuthReturn(`?code=${code}&sb_flow_id=${flowId}`, '')
  assert.equal(details.kind, 'code')
  let calls = 0
  assert.deepEqual(
    await redeemAuthCode(
      {
        exchangeCodeForSession: async (sent, options) => {
          calls++
          assert.equal(sent, code)
          assert.equal(options?.flowId, flowId)
          return {
            data: { session: {}, user: { id: 'user', is_anonymous: false } },
            error: null,
          }
        },
      },
      details,
    ),
    { kind: 'signedIn' },
  )
  assert.equal(calls, 1)
  const missing = { session: null, user: null }
  assert.deepEqual(
    await redeemAuthCode(
      { exchangeCodeForSession: async () => ({ data: missing, error: null }) },
      details,
    ),
    { kind: 'failed' },
  )
  assert.deepEqual(
    await redeemAuthCode(
      {
        exchangeCodeForSession: async () => ({
          data: missing,
          error: { status: 503 },
        }),
      },
      details,
    ),
    { kind: 'network' },
  )
  assert.deepEqual(
    await redeemAuthCode(
      {
        exchangeCodeForSession: async () => ({
          data: { session: {}, user: { id: 'user', is_anonymous: true } },
          error: null,
        }),
      },
      details,
    ),
    { kind: 'failed' },
  )
  assert.deepEqual(
    await redeemAuthCode(
      {
        exchangeCodeForSession: async () => ({
          data: { session: {}, user: { id: 'user' }, redirectType: 'recovery' },
          error: null,
        }),
      },
      details,
    ),
    { kind: 'recovery', userId: 'user' },
  )
})
