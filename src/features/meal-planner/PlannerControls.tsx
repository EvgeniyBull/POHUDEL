import { Checkbox } from '../../components/ui/Checkbox'
import { Select } from '../../components/ui/Select'
import { useEffect, useRef } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { mealSlots } from '../../services/nutrition/food'
import { ingredientUnits } from '../../types/planner'
import type { MealSlot } from '../../types/nutrition'

export function MealSelect({
  defaultValue,
  name = 'slot',
}: {
  defaultValue: MealSlot
  name?: string
}) {
  const { t } = useLocale()
  return (
    <Select
      label={t('diary.meal')}
      name={name}
      defaultValue={defaultValue}
      options={mealSlots.map((value) => ({
        value,
        label: t(`meals.${value}`),
      }))}
    />
  )
}

export function UnitSelect({
  name,
  defaultValue = 'g',
}: {
  name: string
  defaultValue?: string
}) {
  const { t } = useLocale()
  return (
    <Select
      name={name}
      defaultValue={defaultValue}
      label={t('planning.unit')}
      options={ingredientUnits.map((value) => ({
        value,
        label: t(`planning.unit_${value}`),
      }))}
    />
  )
}

export function MealCheckboxes({ slots }: { slots: readonly MealSlot[] }) {
  const { t } = useLocale()
  return (
    <div className="check-grid">
      {mealSlots.map((slot) => (
        <label className="check-tile" key={slot}>
          <Checkbox
            name="slots"
            value={slot}
            defaultChecked={slots.includes(slot)}
          />
          <span>{t(`meals.${slot}`)}</span>
        </label>
      ))}
    </div>
  )
}

export function ActionError({ message }: { message: string }) {
  return message ? (
    <p className="form-error" role="alert">
      {message}
    </p>
  ) : null
}

export function PlannerFormHeading({ title }: { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' })
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <h2 ref={heading} tabIndex={-1}>
      {title}
    </h2>
  )
}
