/**
 * Pure rules for the Add sheet link field and the manual entry / Edit recipe form (DESIGN.md 4.5, 4.6).
 * Errors are reported per group so each one shows as a red footer under its group (DESIGN.md 3.9).
 * No React or DOM here, so it is tested with `node --test`.
 */

import { checkImportLink as checkLink, findImportLink } from "../../shared/import-link.js";
import { t, type MessageKey } from "./i18n.ts";

export type IngredientDraft = { amount: string; unit: string; name: string; kcal: string };

export type RecipeFormValues = {
  title: string;
  category: string;
  cuisine: string;
  servings: number | null;
  prep: string;
  description: string;
  steps: string;
  /** Manual entry only. */
  ingredients: IngredientDraft[];
  /** Edit only. */
  allergens: string[];
  /** Edit only: one kid job per step line. */
  stepJobs: string;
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
  }>;
  allergenTags: string[];
  stepJobs: string[];
  sourceUrls: string[];
};

export const emptyIngredient = (): IngredientDraft => ({ amount: "", unit: "g", name: "", kcal: "" });

function optionalNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" ? null : Number(trimmed);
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

  const ingredients =
    mode === "manual"
      ? values.ingredients
          .filter((item) => item.name.trim())
          .map((item) => ({
            amount: optionalNumber(item.amount),
            unit: item.unit.trim(),
            name: item.name.trim().slice(0, 250),
            nutrition: { calories: optionalNumber(item.kcal), protein: null, carbs: null, fat: null },
          }))
      : [];
  if (mode === "manual") {
    const unnamedWithAmount = values.ingredients.some((item) => !item.name.trim() && item.amount.trim());
    if (ingredients.length === 0) errors.ingredients = t("form.error.noIngredients");
    else if (unnamedWithAmount) errors.ingredients = t("form.error.ingredientName");
    else if (ingredients.some((item) => item.amount != null && (!Number.isFinite(item.amount) || item.amount < 0)))
      errors.ingredients = t("form.error.amounts");
    else if (
      ingredients.some(
        (item) => item.nutrition.calories != null && (!Number.isFinite(item.nutrition.calories) || item.nutrition.calories < 0),
      )
    )
      errors.ingredients = t("form.error.calories");
  }

  const steps = values.steps
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (steps.length === 0) errors.steps = t("form.error.steps");

  if (Object.keys(errors).length > 0) return { errors, payload: null };

  const stepJobs = values.stepJobs
    .split("\n")
    .map((job) => job.trim())
    .slice(0, steps.length);
  while (stepJobs.length < steps.length) stepJobs.push("");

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
