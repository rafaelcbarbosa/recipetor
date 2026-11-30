export type RecipeFilters = {
  q?: string;
  meals?: string[];
  cuisines?: string[];
  diets?: string[];
  allergens?: string[];
};

export type FilterableRecipe = {
  title?: string | null;
  description?: string | null;
  category?: string | null;
  cuisine?: string | null;
  mealTypes?: string[] | null;
  dietTags?: string[] | null;
  customTags?: string[] | null;
  allergenTags?: string[] | null;
  ingredients?: Array<{ name?: string | null } | null> | null;
};

export const ALLERGENS: string[];
export function searchText(recipe: FilterableRecipe): string;
export function matchesRecipe(recipe: FilterableRecipe, filters?: RecipeFilters): boolean;
export function filtersFromParams(params: URLSearchParams): Required<RecipeFilters>;
