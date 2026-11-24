import type { Food } from '../../types/nutrition.ts'

function usdaFood(
  id: string,
  name: string,
  calories: number,
  proteinGrams: number,
  fatGrams: number,
  carbohydrateGrams: number,
): Food {
  return {
    id: `usda-${id}`,
    name,
    source: 'usda',
    per100g: { calories, proteinGrams, fatGrams, carbohydrateGrams },
  }
}

// USDA Standard Reference Legacy, values per 100 g of the named preparation.
export const starterFoods = [
  usdaFood('09003', 'Apple, raw with skin', 52, 0.26, 0.17, 13.81),
  usdaFood('09040', 'Banana, raw', 89, 1.09, 0.33, 22.84),
  usdaFood('05064', 'Chicken breast, roasted, meat only', 165, 31.02, 3.57, 0),
  usdaFood('01256', 'Greek yogurt, plain, nonfat', 59, 10.19, 0.39, 3.6),
  usdaFood('01129', 'Egg, whole, hard-boiled', 155, 12.58, 10.61, 1.12),
  usdaFood('20045', 'White long-grain rice, cooked', 130, 2.69, 0.28, 28.17),
]
