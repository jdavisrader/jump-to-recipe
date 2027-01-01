import { getAllIngredients } from '../recipe-ingredients';

const ingredient = (name: string, position: number) => ({
  id: `00000000-0000-4000-8000-00000000000${position}`,
  name,
  amount: 1,
  unit: 'cup' as const,
  position,
});

describe('getAllIngredients', () => {
  it('returns the flat list when the recipe has no sections', () => {
    const flat = [ingredient('flour', 0), ingredient('sugar', 1)];
    expect(getAllIngredients({ ingredients: flat, ingredientSections: [] })).toEqual(flat);
  });

  it('returns section items in section order, then item position', () => {
    const recipe = {
      ingredients: [],
      ingredientSections: [
        { id: 's2', name: 'Frosting', order: 1, items: [ingredient('butter', 0)] },
        { id: 's1', name: 'Cake', order: 0, items: [ingredient('eggs', 1), ingredient('flour', 0)] },
      ],
    };
    expect(getAllIngredients(recipe).map((i) => i.name)).toEqual(['flour', 'eggs', 'butter']);
  });

  it('handles missing or malformed columns', () => {
    expect(getAllIngredients({ ingredients: null, ingredientSections: null })).toEqual([]);
  });
});
