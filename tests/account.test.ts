import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IndexedDbNutritionRepository } from '../src/services/storage/indexeddb.ts'
import { publicSupabaseConfig } from '../src/services/supabase/client.ts'
import {
  authIssue,
  passwordIssue,
  readEmailLink,
  safeNextPath,
  validEmail,
} from '../src/services/supabase/auth-validation.ts'
import { sessionOutcome } from '../src/services/supabase/session-policy.ts'
import { localDateKey } from '../src/utils/local-date.ts'

test('accepts public Auth configuration only and leaves guest mode available without it', () => {
  assert.equal(publicSupabaseConfig('', ''), null)
  assert.equal(
    publicSupabaseConfig('https://test.supabase.co', 'sb_secret_demo'),
    null,
  )
  assert.equal(
    publicSupabaseConfig('http://test.supabase.co', 'sb_publishable_demo'),
    null,
  )
  assert.equal(
    publicSupabaseConfig(
      'https://test.supabase.co/path',
      'sb_publishable_demo',
    ),
    null,
  )
  assert.deepEqual(
    publicSupabaseConfig('https://test.supabase.co/', 'sb_publishable_demo'),
    {
      url: 'https://test.supabase.co',
      key: 'sb_publishable_demo',
    },
  )
})

test('validates credentials and rejects untrusted return destinations', () => {
  assert.equal(validEmail('guest@example.invalid'), true)
  for (const email of [
    'guest',
    'guest@@example.invalid',
    'bad value@example.invalid',
  ])
    assert.equal(validEmail(email), false)
  assert.equal(passwordIssue('short', 'short', 8), 'auth.weakPassword')
  assert.equal(passwordIssue('short', 'short', 5), null)
  assert.equal(
    passwordIssue('a'.repeat(8), 'b'.repeat(8)),
    'auth.passwordMismatch',
  )
  assert.equal(
    passwordIssue('ю'.repeat(37), 'ю'.repeat(37)),
    'auth.longPassword',
  )
  assert.equal(passwordIssue('a'.repeat(8), 'a'.repeat(8)), null)
  assert.equal(safeNextPath('/diary?day=2026-11-24'), '/diary?day=2026-11-24')
  for (const target of [
    '//example.invalid',
    '/a/..//',
    '/\\example.invalid',
    'https://example.invalid',
    '/auth/callback',
  ])
    assert.equal(safeNextPath(target), '/')
})

test('verification and recovery links only accept supported purposes and valid tokens', () => {
  const tokenHash = 'a'.repeat(64)
  for (const kind of ['email', 'recovery']) {
    assert.deepEqual(readEmailLink(`?type=${kind}&token_hash=${tokenHash}`), {
      tokenHash,
      kind,
    })
  }
  assert.equal(readEmailLink(`?type=invite&token_hash=${tokenHash}`), null)
  assert.equal(readEmailLink('?type=recovery&token_hash=short'), null)
  assert.equal(readEmailLink('?error=access_denied'), null)
  assert.equal(
    authIssue({ code: 'email_not_confirmed' }),
    'auth.verificationRequired',
  )
  assert.equal(authIssue({ code: 'otp_expired' }), 'auth.linkInvalid')
})

test('session restoration only trusts verified identities and matches offline access to the same session', () => {
  const a = { id: 'a', email: 'a@example.invalid', emailVerified: true }
  const b = { ...a, id: 'b' }
  assert.deepEqual(sessionOutcome(a, null, 'a', null, false), {
    kind: 'verified',
    ...a,
  })
  assert.deepEqual(sessionOutcome(null, new TypeError(), 'a', a, true), {
    kind: 'cached',
    ...a,
  })
  assert.deepEqual(sessionOutcome(null, new TypeError(), 'b', a, true), {
    kind: 'expired',
  })
  assert.deepEqual(sessionOutcome(null, null, undefined, a, true), {
    kind: 'expired',
  })
  assert.deepEqual(sessionOutcome(null, { status: 401 }, 'a', a, true), {
    kind: 'expired',
  })
  assert.deepEqual(sessionOutcome(b, null, 'a', a, false), { kind: 'expired' })
})

test('guest and account data stay separate across reopen and JSON export keeps plan references', async () => {
  const day = localDateKey()
  const project = `https://${crypto.randomUUID()}.supabase.co`
  const userA = crypto.randomUUID()
  const guest = new IndexedDbNutritionRepository(
    `phase5-guest-${crypto.randomUUID()}`,
  )
  const a = IndexedDbNutritionRepository.forAccount(userA, project)
  const aReopened = IndexedDbNutritionRepository.forAccount(userA, project)
  const b = IndexedDbNutritionRepository.forAccount(
    crypto.randomUUID(),
    project,
  )
  const otherProject = IndexedDbNutritionRepository.forAccount(
    userA,
    `${project}.example`,
  )
  try {
    await guest.saveWeight({ day, weightKg: 60, note: 'guest' })
    await a.saveWeight({ day, weightKg: 73, note: 'account A' })
    await b.saveWeight({ day, weightKg: 80, note: 'account B' })
    const recipe = (await a.planner.listRecipes())[0]
    assert.ok(recipe)
    await a.planner.savePlannedMeal({
      day,
      slot: 'breakfast',
      recipeId: recipe.id,
      servings: 1,
    })
    const [meal] = await a.planner.listPlan(day, day)
    assert.ok(meal)
    await a.planner.logPlannedMeals([meal.id])
    a.close()
    const snapshot = await aReopened.exportData()
    assert.equal(snapshot.schema, 'pohudel-data')
    assert.equal(snapshot.version, 1)
    assert.equal(snapshot.diary[0]?.planEntryId, snapshot.mealPlan[0]?.id)
    assert.equal(snapshot.weights[0]?.note, 'account A')
    assert.equal((await guest.exportData()).weights[0]?.note, 'guest')
    assert.equal((await b.exportData()).weights[0]?.note, 'account B')
    assert.equal((await b.exportData()).diary.length, 0)
    assert.equal((await otherProject.exportData()).weights.length, 0)
  } finally {
    aReopened.close()
    await Promise.all(
      [guest, a, b, otherProject].map((repo) => repo.deleteDatabase()),
    )
  }
})
