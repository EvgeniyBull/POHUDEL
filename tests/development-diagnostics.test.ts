import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diagnosticDetails } from '../src/utils/development-diagnostics.ts'

test('development diagnostics keep known error codes and Chrome and Safari frames without private values', () => {
  const issue = new DOMException(
    'Private record and token',
    'QuotaExceededError',
  )
  Object.defineProperty(issue, 'stack', {
    value: [
      'QuotaExceededError: Private record and token',
      '    at save (http://private-host:4173/src/services/storage/indexeddb.ts?token=private:42:9)',
      'save@http://private-host:4173/src/features/diary/FoodEntryForm.tsx:120:5',
      '    at other (https://secret.example/elsewhere/a.js:2:2)',
    ].join('\n'),
  })
  assert.deepEqual(diagnosticDetails(issue), {
    code: 'QuotaExceededError',
    stack: [
      'src/services/storage/indexeddb.ts:42:9',
      'src/features/diary/FoodEntryForm.tsx:120:5',
    ],
  })
  assert.deepEqual(diagnosticDetails({ message: 'private' }), {
    code: 'UnexpectedError',
    stack: [],
  })
  const safari = new Error('private')
  safari.stack = 'save@http://private-host:4173/src/utils/record-id.ts:6:3'
  assert.deepEqual(diagnosticDetails(safari).stack, [
    'src/utils/record-id.ts:6:3',
  ])
})
