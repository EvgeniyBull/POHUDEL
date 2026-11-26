import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  guestModeSelected,
  guestOfferOnEntry,
  newEmailSignup,
  requiresWelcome,
  setGuestMode,
  signupMarkerKey,
  signupProof,
} from '../src/services/supabase/account-entry.ts'
import { missingSessionOutcome } from '../src/services/supabase/session-policy.ts'

test('only the confirmed OTP user from this signup can carry a one-time guest offer', () => {
  const marker = 'test-correlation-marker'
  const user = { id: 'new-user', user_metadata: { [signupMarkerKey]: marker } }
  const pending = signupProof(user, marker)
  assert.deepEqual(pending, { id: user.id, marker })
  assert.equal(newEmailSignup(user, pending), false)
  const verified = { ...user, email_confirmed_at: '2026-11-26T09:00:00Z' }
  assert.equal(newEmailSignup(verified, pending), true)
  assert.equal(newEmailSignup(verified), false)
  assert.equal(
    newEmailSignup({ ...verified, id: 'returning-user' }, pending),
    false,
  )
  assert.equal(signupProof(verified, marker), undefined)
  assert.equal(signupProof(user, 'different-attempt'), undefined)
  assert.equal(guestOfferOnEntry({ newEmailSignup: user.id }, user.id), true)
  assert.equal(
    guestOfferOnEntry({ newEmailSignup: user.id }, 'returning-user'),
    false,
  )
  assert.equal(guestOfferOnEntry({ newEmailSignup: user.id }, undefined), false)
  // Existing password login, returning login and Google each navigate without signup state.
  assert.equal(guestOfferOnEntry(null, user.id), false)
})

test('after logout guest access is cleared and the welcome screen requires a new explicit choice', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    removeItem: (key: string) => {
      values.delete(key)
    },
  }
  const needsWelcome = (account: string) =>
    requiresWelcome(account, guestModeSelected(storage))
  assert.equal(needsWelcome('guest'), true)
  assert.equal(needsWelcome('loading'), false)
  setGuestMode(storage, true)
  assert.equal(needsWelcome('guest'), false)
  setGuestMode(storage, false)
  assert.equal(needsWelcome('guest'), true)
  assert.equal(needsWelcome('expired'), true)
  assert.equal(needsWelcome('cached'), false)
  assert.equal(needsWelcome('verified'), false)
})

test('a missing SDK session after offline or transient refresh preserves only the previously verified account', () => {
  const cached = { id: 'verified-user' }
  assert.deepEqual(missingSessionOutcome(cached, null, true), {
    kind: 'cached',
    ...cached,
  })
  assert.deepEqual(missingSessionOutcome(cached, new TypeError(), false), {
    kind: 'cached',
    ...cached,
  })
  assert.deepEqual(missingSessionOutcome(cached, { status: 503 }, false), {
    kind: 'cached',
    ...cached,
  })
  assert.deepEqual(missingSessionOutcome(cached, { status: 401 }, true), {
    kind: 'expired',
  })
  assert.deepEqual(missingSessionOutcome(cached, null, false), {
    kind: 'expired',
  })
  assert.deepEqual(missingSessionOutcome(null, null, true), { kind: 'guest' })
})
