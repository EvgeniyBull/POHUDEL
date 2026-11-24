import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deleteAccount } from '../supabase/functions/delete-account/handler.ts'

const now = 2000000000
const confirmation = { confirm: true }

function fixture() {
  const deleted: string[] = []
  return {
    deleted,
    dependencies: {
      now: () => now,
      async verifyIdentity(token: string) {
        if (token === 'invalid') return null
        return {
          id: token === 'oauth' ? 'account-b' : 'account-a',
          authenticationMethods: [
            {
              method:
                token === 'refreshed'
                  ? 'token_refresh'
                  : token === 'oauth'
                    ? 'oauth'
                    : 'password',
              timestamp: now - (token === 'expired' ? 301 : 1),
            },
          ],
        }
      },
      async hardDelete(id: string) {
        deleted.push(id)
      },
    },
  }
}

function request(token?: string, body: unknown = confirmation) {
  return new Request('https://example.test/delete-account', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: JSON.stringify(body),
  })
}

test('account deletion rejects requests without a verified identity, confirmation or recent sign-in', async () => {
  const { dependencies, deleted } = fixture()
  for (const [input, code] of [
    [request(), 401],
    [request('invalid'), 401],
    [request('expired'), 403],
    [request('refreshed'), 403],
    [request('password', { confirm: false }), 400],
    [request('password', { confirm: true, userId: 'account-b' }), 400],
  ] as const) {
    assert.equal((await deleteAccount(input, dependencies)).status, code)
  }
  assert.deepEqual(deleted, [])
})

test('account deletion accepts recent Password and OAuth and only deletes the verified caller', async () => {
  const { dependencies, deleted } = fixture()
  assert.equal(
    (await deleteAccount(request('password'), dependencies)).status,
    204,
  )
  assert.deepEqual(deleted, ['account-a'])
  assert.equal(
    (await deleteAccount(request('oauth'), dependencies)).status,
    204,
  )
  assert.deepEqual(deleted, ['account-a', 'account-b'])
})

test('an unconfirmed deletion never returns success or backend details', async () => {
  const { dependencies } = fixture()
  const response = await deleteAccount(request('oauth'), {
    ...dependencies,
    async hardDelete() {
      throw new Error('private backend error')
    },
  })
  assert.equal(response.status, 503)
  assert.deepEqual(await response.json(), { code: 'deletion_unconfirmed' })
})
