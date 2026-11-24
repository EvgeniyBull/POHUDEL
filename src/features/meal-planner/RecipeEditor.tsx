import { useNutritionRepository } from '../../app/nutrition-context'
import { useState } from 'react'
import {
  nutrientKeys,
  nutrientLabels,
} from '../../components/shared/NutrientValues'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { isMealSlot } from '../../services/nutrition/food'
import { textFor } from '../../services/planner/planning'
import type { Nutrients } from '../../types/nutrition'
import { difficulties } from '../../types/planner'
import type { Ingredient, Recipe } from '../../types/planner'
import { parseDecimal } from '../../utils/decimal'
import { RecipePhoto } from './RecipePhoto'
import { photoSource, readRecipePhoto, recipePhoto } from './recipe-photo'
import {
  ActionError,
  MealCheckboxes,
  PlannerFormHeading,
  UnitSelect,
} from './PlannerControls'
import {
  field,
  ingredientUnit,
  localized,
  terms,
  usePlannerAction,
} from './planner-ui'

export function RecipeEditor({
  recipe,
  onCancel,
  onSaved,
}: {
  recipe?: Recipe
  onCancel: () => void
  onSaved: (id: string) => void
}) {
  const { t, language, errorText } = useLocale()
  const [photo, setPhoto] = useState(() => recipePhoto(recipe))
  const [readingPhoto, setReadingPhoto] = useState(false)
  const [photoError, setPhotoError] = useState<unknown>()
  const [ingredients, setIngredients] = useState<
    { id: string; ingredient?: Ingredient }[]
  >(
    () =>
      recipe?.ingredients.map((ingredient) => ({
        id: crypto.randomUUID(),
        ingredient,
      })) ?? [{ id: crypto.randomUUID() }],
  )
  const { planner } = useNutritionRepository()
  const { run, pending, message } = usePlannerAction()

  return (
    <Card className="form-card recipe-editor">
      <PlannerFormHeading
        title={t(
          recipe?.origin === 'custom'
            ? 'planning.editRecipe'
            : recipe
              ? 'planning.editCopy'
              : 'planning.newRecipe',
        )}
      />
      <form
        className="data-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (readingPhoto) return
          const data = new FormData(event.currentTarget)
          void run(async () => {
            const perServing: Nutrients = {
              calories: parseDecimal(field(data, 'calories')),
              proteinGrams: parseDecimal(field(data, 'proteinGrams')),
              fatGrams: parseDecimal(field(data, 'fatGrams')),
              carbohydrateGrams: parseDecimal(field(data, 'carbohydrateGrams')),
            }
            return planner.saveRecipe(
              {
                photo,
                name: localized(field(data, 'name'), language, recipe?.name),
                description: localized(
                  field(data, 'description'),
                  language,
                  recipe?.description,
                ),
                slots: data.getAll('slots').map(String).filter(isMealSlot),
                ingredients: ingredients.map(({ id, ingredient }) => ({
                  name: localized(
                    field(data, `name-${id}`),
                    language,
                    ingredient?.name,
                  ),
                  amount: parseDecimal(field(data, `amount-${id}`)),
                  unit: ingredientUnit(field(data, `unit-${id}`)),
                })),
                steps: field(data, 'steps')
                  .split(/\r?\n/)
                  .map((step) => step.trim())
                  .filter(Boolean)
                  .map((step, index) =>
                    localized(step, language, recipe?.steps[index]),
                  ),
                servings: parseDecimal(field(data, 'servings')),
                gramsPerServing: parseDecimal(field(data, 'grams')),
                minutes: field(data, 'minutes')
                  ? parseDecimal(field(data, 'minutes'))
                  : undefined,
                difficulty: difficulties.find(
                  (value) => value === field(data, 'difficulty'),
                ),
                tags: terms(field(data, 'tags')),
                notes: localized(field(data, 'notes'), language, recipe?.notes),
                perServing,
              },
              recipe?.origin === 'custom' ? recipe.id : undefined,
            )
          }, onSaved)
        }}
      >
        <fieldset className="data-form form-body" disabled={pending}>
          <div className="form-field">
            {photo && (
              <RecipePhoto src={photoSource(photo)} alt={t('planning.photo')} />
            )}
            <label className="form-field">
              <span>{t('planning.photo')}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
                disabled={readingPhoto}
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (!file) return
                  setReadingPhoto(true)
                  setPhotoError(undefined)
                  try {
                    setPhoto(await readRecipePhoto(file))
                  } catch (error) {
                    setPhotoError(error)
                  } finally {
                    setReadingPhoto(false)
                  }
                }}
              />
            </label>
            {photo && (
              <button
                type="button"
                className="action action-secondary"
                disabled={readingPhoto}
                onClick={() => {
                  setPhoto(undefined)
                  setPhotoError(undefined)
                }}
              >
                {t('planning.removePhoto')}
              </button>
            )}
            {readingPhoto && <p role="status">{t('planning.readingPhoto')}</p>}
            {photoError !== undefined && (
              <ActionError
                message={errorText(photoError, 'planning.photoInvalid')}
              />
            )}
          </div>
          <label className="form-field">
            <span>{t('planning.recipeName')}</span>
            <input
              name="name"
              required
              maxLength={100}
              defaultValue={recipe && textFor(recipe.name, language)}
            />
          </label>
          <label className="form-field">
            <span>{t('planning.description')}</span>
            <textarea
              name="description"
              rows={2}
              maxLength={240}
              defaultValue={recipe && textFor(recipe.description, language)}
            />
          </label>
          <fieldset className="form-field">
            <legend>{t('planning.category')}</legend>
            <MealCheckboxes slots={recipe?.slots ?? ['breakfast']} />
          </fieldset>
          <div className="form-columns">
            <label className="form-field">
              <span>{t('planning.recipeYield')}</span>
              <input
                name="servings"
                inputMode="numeric"
                defaultValue={recipe?.servings ?? 1}
                required
              />
            </label>
            <label className="form-field">
              <span>{t('planning.servingWeight')}</span>
              <input
                name="grams"
                inputMode="decimal"
                defaultValue={recipe?.gramsPerServing}
                required
              />
            </label>
            <label className="form-field">
              <span>{t('planning.minutes')}</span>
              <input
                name="minutes"
                inputMode="numeric"
                defaultValue={recipe?.minutes}
              />
            </label>
            <Select
              label={t('planning.difficulty')}
              name="difficulty"
              defaultValue={recipe?.difficulty ?? 'unspecified'}
              options={['unspecified', ...difficulties].map((value) => ({
                value,
                label: t(`planning.${value}`),
              }))}
            />
          </div>
          <fieldset className="form-field">
            <legend>{t('planning.perServing')}</legend>
            <p className="field-hint">{t('planning.perServingHint')}</p>
            <div className="form-columns">
              {nutrientKeys.map((key) => (
                <label className="form-field" key={key}>
                  <span>
                    {t(nutrientLabels[key])} (
                    {t(key === 'calories' ? 'common.kcal' : 'common.g')})
                  </span>
                  <input
                    name={key}
                    inputMode="decimal"
                    defaultValue={recipe?.perServing[key]}
                    required
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="form-field">
            <legend>{t('planning.ingredients')}</legend>
            <div className="feature-stack">
              {ingredients.map(({ id, ingredient }) => (
                <div key={id} className="ingredient-editor">
                  <label className="form-field">
                    <span>{t('planning.ingredient')}</span>
                    <input
                      name={`name-${id}`}
                      maxLength={120}
                      required
                      defaultValue={
                        ingredient && textFor(ingredient.name, language)
                      }
                    />
                  </label>
                  <div className="form-columns">
                    <label className="form-field">
                      <span>{t('planning.amount')}</span>
                      <input
                        name={`amount-${id}`}
                        inputMode="decimal"
                        required
                        defaultValue={ingredient?.amount}
                      />
                    </label>
                    <UnitSelect
                      name={`unit-${id}`}
                      defaultValue={ingredient?.unit}
                    />
                  </div>
                  {ingredients.length > 1 && (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() =>
                        setIngredients((rows) =>
                          rows.filter((row) => row.id !== id),
                        )
                      }
                    >
                      {t('common.delete')}
                    </button>
                  )}
                </div>
              ))}
              <button
                className="action action-secondary"
                type="button"
                disabled={ingredients.length >= 50}
                onClick={() =>
                  setIngredients((rows) => [
                    ...rows,
                    { id: crypto.randomUUID() },
                  ])
                }
              >
                {t('planning.addIngredient')}
              </button>
            </div>
          </fieldset>
          <label className="form-field">
            <span>{t('planning.stepInput')}</span>
            <textarea
              name="steps"
              rows={4}
              required
              maxLength={4000}
              defaultValue={recipe?.steps
                .map((step) => textFor(step, language))
                .join('\n')}
            />
          </label>
          <label className="form-field">
            <span>{t('planning.tags')}</span>
            <input
              name="tags"
              maxLength={200}
              defaultValue={recipe?.tags.join(', ')}
            />
          </label>
          <label className="form-field">
            <span>{t('planning.notes')}</span>
            <textarea
              name="notes"
              rows={2}
              maxLength={500}
              defaultValue={recipe && textFor(recipe.notes, language)}
            />
          </label>
        </fieldset>
        <ActionError message={message} />
        <div className="form-actions">
          <button
            className="action action-secondary"
            type="button"
            disabled={pending}
            onClick={onCancel}
          >
            {t('common.cancel')}
          </button>
          <button
            className="action"
            type="submit"
            disabled={pending || readingPhoto}
          >
            {t(pending ? 'common.saving' : 'common.save')}
          </button>
        </div>
      </form>
    </Card>
  )
}
