import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { dateFromKey, localDateKey, shiftDay } from '../../utils/local-date'
import {
  calendarDays,
  firstCalendarDay,
  lastCalendarDay,
  limitCalendarDay,
  shiftCalendarMonth,
  weekdayColumn,
} from './calendar-date'

export function DatePicker({
  label,
  name,
  defaultValue,
  min = firstCalendarDay,
  max = lastCalendarDay,
  disabled,
  onChange,
}: {
  label: string
  name: string
  defaultValue: string
  min?: string
  max?: string
  disabled?: boolean
  onChange?: (day: string) => void
}) {
  const { t, language, calendarDate, day: formatDay } = useLocale()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const focusedDay = useRef<HTMLButtonElement>(null)
  const [value, setValue] = useState(
    /^\d{4}-\d{2}-\d{2}$/.test(defaultValue) ? defaultValue : '',
  )
  const today = localDateKey()
  const [active, setActive] = useState(() =>
    limitCalendarDay(value || today, min, max),
  )
  const [jumpYear, setJumpYear] = useState('')
  const [open, setOpen] = useState(false)
  const firstWeekday = language === 'ru' ? 1 : 0
  const month = active.slice(0, 7)
  const monthLabel = new Intl.DateTimeFormat(language, {
    month: 'long',
    year: 'numeric',
  }).format(dateFromKey(active))
  const weekdayNames = new Intl.DateTimeFormat(language, { weekday: 'short' })
  const days = calendarDays(active, firstWeekday)

  function show() {
    const selected = limitCalendarDay(value || today, min, max)
    setActive(selected)
    setJumpYear('')
    setOpen(true)
    dialog.current?.showModal()
    requestAnimationFrame(() => focusedDay.current?.focus())
  }

  function choose(day: string) {
    setValue(day)
    if (day !== value) onChange?.(day)
    dialog.current?.close()
  }

  function move(day: string, focus = false) {
    setActive(limitCalendarDay(day, min, max))
    if (focus) requestAnimationFrame(() => focusedDay.current?.focus())
  }

  function gridKey(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key
    const column = weekdayColumn(active, firstWeekday)
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -column,
      End: 6 - column,
    }
    if (key === 'PageUp' || key === 'PageDown') {
      event.preventDefault()
      move(
        shiftCalendarMonth(
          active,
          (key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1),
        ),
        true,
      )
    } else if (typeof offsets[key] === 'number') {
      event.preventDefault()
      const target = shiftDay(active, offsets[key])
      move(target.length === 10 ? target : max, true)
    }
  }

  function jump() {
    if (!/^\d{1,4}$/.test(jumpYear) || Number(jumpYear) < 1) return
    move(
      shiftCalendarMonth(
        active,
        (Number(jumpYear) - Number(month.slice(0, 4))) * 12,
      ),
      true,
    )
    setJumpYear('')
  }

  return (
    <div className="form-field">
      <label id={`${id}-label`} htmlFor={id}>
        {label}
      </label>
      <input type="hidden" name={name} value={value} disabled={disabled} />
      <button
        ref={trigger}
        id={id}
        type="button"
        className="date-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-dialog`}
        aria-labelledby={`${id}-label ${id}-value`}
        disabled={disabled}
        onClick={show}
      >
        <span id={`${id}-value`}>
          {value ? calendarDate(dateFromKey(value)) : t('calendar.choose')}
        </span>
        <CalendarDays size={18} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        id={`${id}-dialog`}
        className="app-calendar"
        aria-labelledby={`${id}-heading`}
        onClose={() => {
          setOpen(false)
          trigger.current?.focus({ preventScroll: true })
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
      >
        <div className="calendar-content">
          <div className="calendar-toolbar">
            <h2 id={`${id}-heading`}>{label}</h2>
            <button
              type="button"
              className="calendar-arrow"
              aria-label={t('common.cancel')}
              onClick={() => dialog.current?.close()}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="calendar-toolbar">
            <button
              type="button"
              className="calendar-arrow"
              aria-label={t('calendar.previousMonth')}
              disabled={month <= min.slice(0, 7)}
              onClick={() => move(shiftCalendarMonth(active, -1))}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <span
              className="calendar-month"
              id={`${id}-month`}
              aria-live="polite"
            >
              {monthLabel}
            </span>
            <button
              type="button"
              className="calendar-arrow"
              aria-label={t('calendar.nextMonth')}
              disabled={month >= max.slice(0, 7)}
              onClick={() => move(shiftCalendarMonth(active, 1))}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
          <table className="calendar-grid" aria-labelledby={`${id}-month`}>
            <thead>
              <tr>
                {Array.from({ length: 7 }, (_, index) => (
                  <th key={index} scope="col">
                    {weekdayNames.format(
                      new Date(2024, 0, 7 + ((firstWeekday + index) % 7)),
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 6 }, (_, week) => (
                <tr key={week}>
                  {days.slice(week * 7, (week + 1) * 7).map((day, index) => (
                    <td key={index}>
                      {day && (
                        <button
                          ref={day === active ? focusedDay : undefined}
                          type="button"
                          className="calendar-day"
                          tabIndex={day === active ? 0 : -1}
                          aria-label={formatDay(dateFromKey(day))}
                          aria-current={day === today ? 'date' : undefined}
                          aria-pressed={day === value}
                          data-outside={day.slice(0, 7) !== month}
                          disabled={day < min || day > max}
                          onKeyDown={gridKey}
                          onClick={() => choose(day)}
                        >
                          {Number(day.slice(-2))}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="calendar-footer">
            <input
              className="calendar-year"
              aria-label={t('calendar.year')}
              placeholder={month.slice(0, 4)}
              inputMode="numeric"
              maxLength={4}
              value={jumpYear}
              onChange={(event) =>
                setJumpYear(event.target.value.replace(/\D/g, ''))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  jump()
                }
              }}
            />
            <button
              type="button"
              className="calendar-link"
              disabled={!Number(jumpYear)}
              onClick={jump}
            >
              {t('calendar.jumpYear')}
            </button>
            {today >= min && today <= max && (
              <button
                type="button"
                className="calendar-link calendar-today"
                onClick={() => choose(today)}
              >
                {t('common.today')}
              </button>
            )}
          </div>
        </div>
      </dialog>
    </div>
  )
}
