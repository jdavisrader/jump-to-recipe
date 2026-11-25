import type { Ingredient } from '@/types/recipe';
import type { IngredientSection } from '@/types/sections';

interface RecipeIngredientSource {
  ingredients: unknown;
  ingredientSections?: unknown;
}

/**
 * All of a recipe's ingredients in display order, whichever column holds them.
 * Recipes with sections store their ingredients only in `ingredientSections`
 * (the flat `ingredients` list is left empty), so readers must check both.
 * Stopgap until recipes are stored in one shape (schema cleanup plan, Phase 3).
 */
export function getAllIngredients(recipe: RecipeIngredientSource): Ingredient[] {
  const sections = Array.isArray(recipe.ingredientSections)
    ? (recipe.ingredientSections as IngredientSection[])
    : [];
  const sectionItems = [...sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((section) => [...section.items].sort((a, b) => a.position - b.position));

  if (sectionItems.length > 0) {
    return sectionItems;
  }
  return Array.isArray(recipe.ingredients) ? (recipe.ingredients as Ingredient[]) : [];
}
