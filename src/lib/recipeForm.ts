/**
 * Pure rules for the Add sheet link field and the manual entry / Edit recipe form (DESIGN.md 4.5, 4.6).
 * Errors are reported per group so each one shows as a red footer under its group (DESIGN.md 3.9).
 * No React or DOM here, so it is tested with `node --test`.
 */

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

  if (!title) errors.details = "Add a title.";
  else if (prep != null && (!Number.isInteger(prep) || prep < 1 || prep > 1440))
    errors.details = "Prep time must be a whole number from 1 to 1440 minutes.";
  else if (servings != null && (!Number.isFinite(servings) || servings < 1 || servings > 1000))
    errors.details = "Servings must be from 1 to 1000.";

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
    if (ingredients.length === 0) errors.ingredients = "Add at least one ingredient.";
    else if (unnamedWithAmount) errors.ingredients = "Give every ingredient a name.";
    else if (ingredients.some((item) => item.amount != null && (!Number.isFinite(item.amount) || item.amount < 0)))
      errors.ingredients = "Amounts must be numbers, like 2 or 0.5.";
    else if (
      ingredients.some(
        (item) => item.nutrition.calories != null && (!Number.isFinite(item.nutrition.calories) || item.nutrition.calories < 0),
      )
    )
      errors.ingredients = "Calories must be numbers, like 120.";
  }

  const steps = values.steps
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (steps.length === 0) errors.steps = "Add at least one step.";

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

const INSTAGRAM_HOSTS = ["instagram.com", "www.instagram.com", "m.instagram.com"];

/** A link to attach in Edit recipe: any Instagram URL, scheme optional. */
export function parseInstagramLink(input: string): { url: string } | { error: string } {
  const value = input.trim();
  if (!value) return { error: "Paste an Instagram link." };
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return { error: "That isn't a valid link." };
  }
  if (!INSTAGRAM_HOSTS.includes(parsed.hostname.toLowerCase())) return { error: "Use an Instagram post or reel link." };
  return { url: parsed.href };
}

/** A link to import from the Add sheet: a public Instagram post, reel or TV link. */
export function checkImportLink(input: string): { url: string } | { error: string } {
  const trimmed = input.trim();
  if (!trimmed) return { error: "Paste an Instagram link first." };
  // Phones often copy the link with text around it ("Watch this reel… https://…"), so pick the link out.
  const value = trimmed.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:instagram\.com|instagr\.am)\/\S+/i)?.[0] ?? trimmed;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return { error: "That isn't a complete link. Paste the whole Instagram link." };
  }
  const host = url.hostname.toLowerCase();
  if (!INSTAGRAM_HOSTS.includes(host) && host !== "instagr.am") {
    return { error: "That doesn't look like an Instagram post or reel link." };
  }
  // Post and reel links, also with the account name first (instagram.com/name/reel/CODE/).
  const post = url.pathname.match(/^\/(?:[A-Za-z0-9._]+\/)?(p|reels?|tv)\/([A-Za-z0-9_-]+)\/?$/i);
  if (!post) return { error: "That doesn't look like an Instagram post or reel link." };
  const kind = post[1].toLowerCase() === "reels" ? "reel" : post[1].toLowerCase();
  return { url: `https://www.instagram.com/${kind}/${post[2]}/${url.search}` };
}

/** Finds the first link in text shared to the app (share_target puts it in url, text or title). */
export function sharedLinkFrom(params: URLSearchParams): string {
  const text = ["url", "text", "title"].map((key) => params.get(key) ?? "").join(" ");
  const instagram = text.match(/https?:\/\/(?:www\.|m\.)?instagram\.com\/\S+/i);
  if (instagram) return instagram[0];
  return text.match(/https?:\/\/\S+/i)?.[0] ?? "";
}
