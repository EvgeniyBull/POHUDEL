import { useNutritionRepository } from '../../app/nutrition-context'
import { ChevronLeft, Plus, Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NutrientValues } from '../../components/shared/NutrientValues'
import { Card } from '../../components/ui/Card'
import { DatePicker } from '../../components/ui/DatePicker'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { isMealSlot, mealSlots } from '../../services/nutrition/food'
import { normalizeIngredient, textFor } from '../../services/planner/planning'
import { recipeIngredients } from '../../services/planner/shopping'
import type { Recipe } from '../../types/planner'
import { parseDecimal } from '../../utils/decimal'
import { DomainError } from '../../utils/DomainError'
import { ActionError, MealSelect } from './PlannerControls'
import { RecipeEditor } from './RecipeEditor'
import { RecipePhoto } from './RecipePhoto'
import { photoSource, recipePhoto } from './recipe-photo'
import { field, usePlannerAction } from './planner-ui'

function RecipeMealForm({
  recipe,
  day,
  today,
  mode,
  onClose,
  onSaved,
}: {
  recipe: Recipe
  day: string
  today: string
  mode: 'plan' | 'diary'
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { planner } = useNutritionRepository()
  const { pending, message, run } = usePlannerAction('recipe.meal')
  return (
    <form
      className="data-form form-summary"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void run(async () => {
          const slot = field(data, 'slot')
          const date = field(data, 'day')
          const servings = parseDecimal(field(data, 'servings'))
          if (!isMealSlot(slot))
            throw new DomainError('errors.meal', 'Select a meal.')
          if (mode === 'diary')
            await planner.logRecipe(recipe.id, date, slot, servings)
          else
            await planner.savePlannedMeal({
              day: date,
              slot,
              recipeId: recipe.id,
              servings,
            })
        }, onSaved)
      }}
    >
      <fieldset className="data-form form-body" disabled={pending}>
        <DatePicker
          label={t('common.date')}
          name="day"
          defaultValue={mode === 'diary' && day > today ? today : day}
          max={mode === 'diary' ? today : undefined}
        />
        <div className="form-columns">
          <MealSelect defaultValue={recipe.slots[0] ?? 'breakfast'} />
          <label className="form-field">
            <span>
              {t(
                mode === 'diary'
                  ? 'planning.logPortion'
                  : 'planning.planPortion',
              )}
            </span>
            <input
              name="servings"
              inputMode="decimal"
              defaultValue={1}
              required
            />
          </label>
        </div>
      </fieldset>
      <ActionError message={message} />
      <div className="form-actions">
        <button
          className="action action-secondary"
          type="button"
          disabled={pending}
          onClick={onClose}
        >
          {t('common.cancel')}
        </button>
        <button className="action" type="submit" disabled={pending}>
          {t(
            pending
              ? 'common.saving'
              : mode === 'diary'
                ? 'planning.logConfirm'
                : 'planning.assign',
          )}
        </button>
      </div>
    </form>
  )
}

function RecipeDetails({
  recipe,
  day,
  today,
  onEdit,
  onBack,
}: {
  recipe: Recipe
  day: string
  today: string
  onEdit: () => void
  onBack: () => void
}) {
  const { t, language, number } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()
  const [mode, setMode] = useState<'plan' | 'diary' | 'delete'>()
  const [status, setStatus] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' })
    heading.current?.focus({ preventScroll: true })
  }, [recipe.id])

  return (
    <Card className="recipe-detail">
      <button type="button" className="text-link recipe-back" onClick={onBack}>
        <ChevronLeft size={18} aria-hidden="true" />
        {t('common.back')}
      </button>
      <RecipePhoto
        src={photoSource(recipePhoto(recipe))}
        alt={textFor(recipe.name, language)}
      />
      <h2 ref={heading} tabIndex={-1}>
        {textFor(recipe.name, language)}
      </h2>
      {textFor(recipe.description, language) && (
        <p className="field-hint">{textFor(recipe.description, language)}</p>
      )}
      <div className="recipe-meta">
        <span>
          {t('planning.planAmount', { value: number(recipe.servings) })}
        </span>
        <span>
          {number(recipe.gramsPerServing)} {t('common.g')} /{' '}
          {t('planning.servings').toLocaleLowerCase(language)}
        </span>
        {recipe.minutes && (
          <span>
            {t('planning.minutesShort', { value: number(recipe.minutes) })}
          </span>
        )}
        {recipe.difficulty && <span>{t(`planning.${recipe.difficulty}`)}</span>}
        {recipe.slots.map((slot) => (
          <span key={slot}>{t(`meals.${slot}`)}</span>
        ))}
        {recipe.tags.map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
      </div>
      <div className="recipe-facts">
        <h3>{t('planning.perServing')}</h3>
        <NutrientValues nutrients={recipe.perServing} />
        {recipe.origin === 'starter' && (
          <p className="field-hint">{t('planning.estimated')}</p>
        )}
      </div>
      <div className="recipe-actions">
        <button
          className="action"
          type="button"
          onClick={() => {
            setStatus('')
            setMode('plan')
          }}
        >
          {t('planning.assign')}
        </button>
        <button
          className="action action-secondary"
          type="button"
          onClick={() => {
            setStatus('')
            setMode('diary')
          }}
        >
          {t('planning.logMeal')}
        </button>
        <button
          className="action action-secondary"
          type="button"
          disabled={pending}
          onClick={() =>
            void run(
              () =>
                planner.addShopping(recipeIngredients(recipe, recipe.servings)),
              () => setStatus('planning.shoppingAdded'),
            )
          }
        >
          {t('planning.shoppingRecipe')}
        </button>
        <button
          className="action action-secondary"
          type="button"
          aria-pressed={recipe.favorite}
          disabled={pending}
          onClick={() =>
            void run(() =>
              planner.setRecipeFavorite(recipe.id, !recipe.favorite),
            )
          }
        >
          <Star
            size={17}
            fill={recipe.favorite ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
          {t(
            recipe.favorite
              ? 'planning.favoriteRemove'
              : 'planning.favoriteAdd',
          )}
        </button>
        <button
          className="action action-secondary"
          type="button"
          onClick={onEdit}
        >
          {t(
            recipe.origin === 'custom'
              ? 'planning.editRecipe'
              : 'planning.editCopy',
          )}
        </button>
        {recipe.origin === 'custom' && (
          <button
            className="action action-secondary"
            type="button"
            onClick={() => setMode('delete')}
          >
            {t('planning.deleteRecipe')}
          </button>
        )}
      </div>
      {status && <p role="status">{t(status)}</p>}
      <ActionError message={message} />
      {(mode === 'plan' || mode === 'diary') && (
        <RecipeMealForm
          key={mode}
          recipe={recipe}
          day={day}
          today={today}
          mode={mode}
          onClose={() => setMode(undefined)}
          onSaved={() => {
            setStatus(mode === 'diary' ? 'diary.saved' : 'planning.saved')
            setMode(undefined)
          }}
        />
      )}
      {mode === 'delete' && (
        <div className="form-summary">
          <p>{t('planning.deleteRecipeConfirm')}</p>
          <div className="form-actions">
            <button
              type="button"
              className="action action-secondary"
              onClick={() => setMode(undefined)}
              disabled={pending}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="action"
              disabled={pending}
              onClick={() =>
                void run(() => planner.deleteRecipe(recipe.id), onBack)
              }
            >
              {t('common.confirmDelete')}
            </button>
          </div>
        </div>
      )}
      <div className="recipe-detail-grid">
        <section>
          <h3>{t('planning.ingredients')}</h3>
          <ul className="recipe-ingredients">
            {recipe.ingredients.map((ingredient, index) => (
              <li key={index}>
                <span>{textFor(ingredient.name, language)}</span>
                <strong>
                  {number(ingredient.amount)}{' '}
                  {ingredient.unit === 'none'
                    ? ''
                    : t(`planning.unit_${ingredient.unit}`)}
                </strong>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3>{t('planning.steps')}</h3>
          <ol className="recipe-steps">
            {recipe.steps.map((step, index) => (
              <li key={index}>{textFor(step, language)}</li>
            ))}
          </ol>
        </section>
      </div>
      {textFor(recipe.notes, language) && (
        <section>
          <h3>{t('planning.notes')}</h3>
          <p className="field-hint">{textFor(recipe.notes, language)}</p>
        </section>
      )}
    </Card>
  )
}

export function Recipes({
  recipes,
  selected,
  day,
  today,
  onSelect,
}: {
  recipes: Recipe[]
  selected: string | null
  day: string
  today: string
  onSelect: (id?: string) => void
}) {
  const { t, language, number } = useLocale()
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()
  const [editing, setEditing] = useState<'new' | 'edit'>()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [favorites, setFavorites] = useState(false)
  const current = recipes.find(({ id }) => id === selected)

  if (editing)
    return (
      <RecipeEditor
        recipe={editing === 'edit' ? current : undefined}
        onCancel={() => setEditing(undefined)}
        onSaved={(id) => {
          setEditing(undefined)
          onSelect(id)
        }}
      />
    )
  if (current)
    return (
      <RecipeDetails
        key={current.id}
        recipe={current}
        day={day}
        today={today}
        onEdit={() => setEditing('edit')}
        onBack={() => onSelect()}
      />
    )
  const query = normalizeIngredient(search)
  const filtered = recipes
    .filter(
      (recipe) =>
        (!favorites || recipe.favorite) &&
        (category === 'all' ||
          recipe.slots.some((slot) => slot === category)) &&
        [
          ...Object.values(recipe.name),
          ...Object.values(recipe.description),
          ...recipe.tags,
        ].some((value) => normalizeIngredient(value).includes(query)),
    )
    .sort((a, b) =>
      textFor(a.name, language).localeCompare(
        textFor(b.name, language),
        language,
      ),
    )

  return (
    <section className="feature-stack">
      {selected && (
        <p className="form-error" role="alert">
          {t('planning.recipeMissing')}
        </p>
      )}
      <Card className="recipe-filters">
        <div className="planner-card-heading">
          <h2>{t('planning.recipes')}</h2>
          <button
            className="action"
            type="button"
            onClick={() => setEditing('new')}
          >
            <Plus size={18} aria-hidden="true" />
            {t('planning.newRecipe')}
          </button>
        </div>
        <div className="form-columns">
          <label className="form-field">
            <span>{t('planning.recipeSearch')}</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <Select
            label={t('planning.categoryFilter')}
            value={category}
            onChange={setCategory}
            options={[
              { value: 'all', label: t('planning.allRecipes') },
              ...mealSlots.map((value) => ({
                value,
                label: t(`meals.${value}`),
              })),
            ]}
          />
        </div>
        <button
          type="button"
          className="action action-secondary"
          aria-pressed={favorites}
          onClick={() => setFavorites(!favorites)}
        >
          <Star
            size={17}
            fill={favorites ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
          {t('planning.favorites')}
        </button>
        <ActionError message={message} />
      </Card>
      {!filtered.length && (
        <Card>
          <p className="field-hint">{t('planning.noRecipes')}</p>
        </Card>
      )}
      <div className="recipe-grid">
        {filtered.map((recipe) => (
          <Card key={recipe.id} className="recipe-tile">
            <button
              type="button"
              className="recipe-open"
              onClick={() => onSelect(recipe.id)}
            >
              <RecipePhoto
                src={photoSource(recipePhoto(recipe))}
                alt=""
                thumbnail
              />
              <span className="page-context">
                {recipe.slots.map((slot) => t(`meals.${slot}`)).join(' · ')}
              </span>
              <strong>{textFor(recipe.name, language)}</strong>
              <span className="field-hint">
                {textFor(recipe.description, language)}
              </span>
              <span className="recipe-energy">
                {number(recipe.perServing.calories)} {t('common.kcal')}{' '}
                {recipe.minutes
                  ? ' · ' +
                    t('planning.minutesShort', {
                      value: number(recipe.minutes),
                    })
                  : ''}
              </span>
            </button>
            <button
              type="button"
              className="icon-button recipe-star"
              aria-pressed={recipe.favorite}
              disabled={pending}
              aria-label={
                t(
                  recipe.favorite
                    ? 'planning.favoriteRemove'
                    : 'planning.favoriteAdd',
                ) +
                ': ' +
                textFor(recipe.name, language)
              }
              onClick={() =>
                void run(() =>
                  planner.setRecipeFavorite(recipe.id, !recipe.favorite),
                )
              }
            >
              <Star
                size={19}
                fill={recipe.favorite ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>
          </Card>
        ))}
      </div>
    </section>
  )
}
