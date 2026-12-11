/**
 * Pure rules for the Add sheet link field and the manual entry / Edit recipe form (DESIGN.md 4.5, 4.6).
 * Errors are reported per group so each one shows as a red footer under its group (DESIGN.md 3.9).
 * No React or DOM here, so it is tested with `node --test`.
 */

import { checkImportLink as checkLink, findImportLink } from "../../shared/import-link.js";
import { t, type MessageKey } from "./i18n.ts";

/**
 * One ingredient row. `key` keeps the row's identity while rows are added, removed and dragged;
 * `from` is the row's index in the saved recipe (null for a new row), so the server can keep its
 * nutrition when only the order changed.
 */
export type IngredientDraft = { key: string; amount: string; unit: string; name: string; kcal: string; from: number | null };

/** One step row; its kid job travels with it when steps are removed or reordered. */
export type StepDraft = { key: string; text: string; job: string };

export type RecipeFormValues = {
  title: string;
  category: string;
  cuisine: string;
  servings: number | null;
  prep: string;
  description: string;
  steps: StepDraft[];
  ingredients: IngredientDraft[];
  /** Edit only. */
  allergens: string[];
  /** Edit only. */
  links: string[];
};

export type FormGroup = "details" | "ingredients" | "steps" | "links";
export type RecipeFormErrors = Partial<Record<FormGroup, string>>;

export type RecipeFormPayload = {
  title: string;
  description: string;
  category: string;
  cuisine: string;
  prepTimeMinutes: number | null;
  basePortions: number | null;
  steps: string[];
  ingredients: Array<{
    amount: number | null;
    unit: string;
    name: string;
    nutrition: { calories: number | null; protein: null; carbs: null; fat: null };
    /** Edit: the row's index in the saved recipe, or null for a new row. */
    from: number | null;
  }>;
  allergenTags: string[];
  stepJobs: string[];
  sourceUrls: string[];
};

export const MAX_INGREDIENTS = 50;
export const MAX_STEPS = 40;

let nextKey = 0;
/** A stable key for a new row, so React keeps each field (and its focus) on its own row. */
export const draftKey = () => `row-${++nextKey}`;

/** A new row starts with no unit ("—"), so "2 tortillas" doesn't become "2 g tortillas". */
export const emptyIngredient = (): IngredientDraft => ({ key: draftKey(), amount: "", unit: "", name: "", kcal: "", from: null });
export const emptyStep = (): StepDraft => ({ key: draftKey(), text: "", job: "" });

/** Moves one row of a list to another position (drag to reorder). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

function optionalNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" ? null : Number(trimmed);
}

/** A row with neither a name nor an amount is an empty row left at the end: it is skipped. */
const isBlankIngredient = (item: IngredientDraft) => !item.name.trim() && !item.amount.trim() && !item.kcal.trim();

/** What a recipe's ingredients and steps say, ignoring row keys and blank rows: to tell whether they changed. */
function ingredientsSignature(values: RecipeFormValues) {
  return JSON.stringify(
    values.ingredients
      .filter((item) => !isBlankIngredient(item))
      .map((item) => [item.from, item.amount.trim(), item.unit.trim(), item.name.trim(), item.kcal.trim()]),
  );
}
function stepsSignature(values: RecipeFormValues) {
  return JSON.stringify(values.steps.filter((step) => step.text.trim()).map((step) => step.text.trim()));
}

/**
 * Edit sends ingredients and steps only when they changed: saving them drops the recipe's stored
 * translations (DESIGN.md 2.9), which a change of category alone shouldn't do.
 */
export function changedLists(initial: RecipeFormValues, values: RecipeFormValues) {
  return {
    ingredients: ingredientsSignature(initial) !== ingredientsSignature(values),
    steps: stepsSignature(initial) !== stepsSignature(values),
  };
}

export function validateRecipeForm(
  values: RecipeFormValues,
  mode: "manual" | "edit",
): { errors: RecipeFormErrors; payload: RecipeFormPayload | null } {
  const errors: RecipeFormErrors = {};
  const title = values.title.trim();
  const prep = optionalNumber(values.prep);
  const servings = values.servings;

  if (!title) errors.details = t("form.error.title");
  else if (prep != null && (!Number.isInteger(prep) || prep < 1 || prep > 1440))
    errors.details = t("form.error.prep");
  else if (servings != null && (!Number.isFinite(servings) || servings < 1 || servings > 1000))
    errors.details = t("form.error.servings");

  const rows = values.ingredients.filter((item) => !isBlankIngredient(item));
  const ingredients = rows
    .filter((item) => item.name.trim())
    .map((item) => ({
      amount: optionalNumber(item.amount),
      unit: item.unit.trim(),
      name: item.name.trim().slice(0, 250),
      nutrition: { calories: optionalNumber(item.kcal), protein: null, carbs: null, fat: null },
      from: mode === "edit" ? item.from : null,
    }));
  if (ingredients.length === 0) errors.ingredients = t("form.error.noIngredients");
  else if (rows.some((item) => !item.name.trim())) errors.ingredients = t("form.error.ingredientName");
  else if (ingredients.length > MAX_INGREDIENTS) errors.ingredients = t("form.error.tooManyIngredients", { max: MAX_INGREDIENTS });
  else if (ingredients.some((item) => item.amount != null && (!Number.isFinite(item.amount) || item.amount < 0)))
    errors.ingredients = t("form.error.amounts");
  else if (
    ingredients.some(
      (item) => item.nutrition.calories != null && (!Number.isFinite(item.nutrition.calories) || item.nutrition.calories < 0),
    )
  )
    errors.ingredients = t("form.error.calories");

  const filled = values.steps
    .map((step) => ({ text: step.text.trim(), job: step.job.trim().slice(0, 60) }))
    .filter((step) => step.text);
  if (filled.length === 0) errors.steps = t("form.error.steps");
  else if (filled.length > MAX_STEPS) errors.steps = t("form.error.tooManySteps", { max: MAX_STEPS });

  if (Object.keys(errors).length > 0) return { errors, payload: null };

  const steps = filled.map((step) => step.text);
  const stepJobs = filled.map((step) => step.job);

  return {
    errors,
    payload: {
      title: title.slice(0, 150),
      description: values.description.trim().slice(0, 500),
      category: values.category,
      cuisine: values.cuisine.trim().slice(0, 50),
      prepTimeMinutes: prep,
      basePortions: servings,
      steps,
      ingredients,
      allergenTags: values.allergens.map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
      stepJobs,
      sourceUrls: values.links,
    },
  };
}

const LINK_ERRORS: Record<"empty" | "incomplete" | "unsupported", MessageKey> = {
  empty: "link.error.empty",
  incomplete: "link.error.incomplete",
  unsupported: "link.error.unsupported",
};

/** A link to import from Add: a public Instagram, Facebook or TikTok post or video (DESIGN.md 4.5). */
export function checkImportLink(input: string): { url: string } | { error: string } {
  const result = checkLink(input);
  return "url" in result ? result : { error: t(LINK_ERRORS[result.code]) };
}

/** A link to attach in Edit recipe: the same posts and videos Add accepts (shared/import-link.js). */
export function parseSourceLink(input: string): { url: string } | { error: string } {
  return checkImportLink(input);
}

/** Finds the link in text shared to the app (share_target puts it in url, text or title). */
export function sharedLinkFrom(params: URLSearchParams): string {
  return findImportLink(["url", "text", "title"].map((key) => params.get(key) ?? "").join(" "));
}
