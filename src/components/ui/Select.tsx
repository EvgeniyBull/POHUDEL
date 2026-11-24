import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { findOption, moveOption } from './select-navigation'

interface Option {
  value: string
  label: string
  lang?: string
}

export function Select({
  label,
  options,
  value,
  onChange,
  defaultValue,
  name,
  placeholder,
  disabled,
  required,
  hint,
}: {
  label: string
  options: readonly Option[]
  value?: string
  onChange?: (value: string) => void
  defaultValue?: string
  name?: string
  placeholder?: string
  disabled?: boolean
  required?: boolean
  hint?: string
}) {
  const { t } = useLocale()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLUListElement>(null)
  const typed = useRef({ value: '', at: 0 })
  const [local, setLocal] = useState(defaultValue ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const picked = value ?? local
  const selected = options.findIndex((option) => option.value === picked)
  const visible = open && !disabled && options.length > 0

  useEffect(() => {
    if (visible) popup.current?.scrollIntoView({ block: 'nearest' })
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const list = popup.current
    const option = list?.children.item(active)
    if (!(option instanceof HTMLElement) || !list) return
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop
    if (
      option.offsetTop + option.offsetHeight >
      list.scrollTop + list.clientHeight
    ) {
      list.scrollTop =
        option.offsetTop + option.offsetHeight - list.clientHeight
    }
  }, [visible, active])

  function show(index = Math.max(0, selected)) {
    setActive(index)
    setOpen(true)
  }

  function choose(index: number) {
    const option = options[index]
    if (option) {
      setLocal(option.value)
      if (option.value !== picked) onChange?.(option.value)
    }
    setOpen(false)
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event
    if (key === 'Escape' && visible) {
      event.stopPropagation()
      event.preventDefault()
      setOpen(false)
    } else if (key === 'Tab' && visible) {
      choose(active)
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault()
      if (visible) setActive(moveOption(active, key, options.length))
      else if (key === 'ArrowDown' || key === 'ArrowUp')
        show(
          selected < 0 ? moveOption(selected, key, options.length) : selected,
        )
      else show(moveOption(selected, key, options.length))
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      if (visible) choose(active)
      else show()
    } else if (
      key.length === 1 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      event.preventDefault()
      const now = Date.now()
      const previous = now - typed.current.at < 650 ? typed.current.value : ''
      const prefix = previous === key ? key : previous + key
      typed.current = { value: prefix, at: now }
      const index = findOption(
        options.map((option) => option.label),
        prefix,
        visible ? active : selected,
      )
      if (index >= 0) {
        if (visible) setActive(index)
        else show(index)
      }
    }
  }

  return (
    <div className="form-field app-select" ref={root}>
      <label id={`${id}-label`} htmlFor={id}>
        {label}
      </label>
      {hint && (
        <span className="field-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {name && (
        <input type="hidden" name={name} value={picked} disabled={disabled} />
      )}
      <button
        ref={trigger}
        type="button"
        id={id}
        role="combobox"
        className="select-trigger"
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-expanded={visible}
        aria-required={required || undefined}
        aria-controls={visible ? `${id}-list` : undefined}
        aria-activedescendant={visible ? `${id}-option-${active}` : undefined}
        disabled={disabled || !options.length}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !root.current?.contains(event.relatedTarget)
          )
            setOpen(false)
        }}
        onClick={() => (visible ? setOpen(false) : show())}
        onKeyDown={keyDown}
      >
        <span lang={options[selected]?.lang} data-placeholder={selected < 0}>
          {options[selected]?.label ?? placeholder ?? t('common.select')}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {visible && (
        <ul
          id={`${id}-list`}
          ref={popup}
          role="listbox"
          aria-labelledby={`${id}-label`}
          className="select-menu"
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${index}`}
              role="option"
              lang={option.lang}
              aria-selected={index === selected}
              data-active={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                choose(index)
                trigger.current?.focus({ preventScroll: true })
              }}
            >
              <span>{option.label}</span>
              {index === selected && <Check size={17} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
