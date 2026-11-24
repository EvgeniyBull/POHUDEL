import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  calendarDays,
  firstCalendarDay,
  lastCalendarDay,
  limitCalendarDay,
  shiftCalendarMonth,
} from '../src/components/ui/calendar-date.ts'

test('calendar uses the locale week start and crosses month boundaries', () => {
  const sunday = calendarDays('2026-11-24', 0)
  const monday = calendarDays('2026-11-24', 1)
  assert.equal(sunday[0], '2026-11-01')
  assert.equal(monday[0], '2026-10-26')
  assert.equal(monday[6], sunday[0])
  assert.equal(monday[41], '2026-12-06')
})

test('month navigation clamps leap days and supported years', () => {
  assert.equal(shiftCalendarMonth('2024-01-31', 1), '2024-02-29')
  assert.equal(shiftCalendarMonth('2024-02-29', 12), '2025-02-28')
  assert.equal(shiftCalendarMonth(firstCalendarDay, -1), firstCalendarDay)
  assert.equal(shiftCalendarMonth(lastCalendarDay, 1), lastCalendarDay)
  assert.ok(calendarDays(lastCalendarDay, 1).includes(null))
  assert.equal(
    limitCalendarDay('2026-11-30', firstCalendarDay, '2026-11-24'),
    '2026-11-24',
  )
})
