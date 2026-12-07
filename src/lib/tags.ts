/**
 * Names of the app's own vocabularies in the reader's language (DESIGN.md 2.9): meals, diets,
 * allergens, common cuisines and units. Recipes keep the English values (they are what the server
 * stores and filters on); only what is shown changes. Anything that isn't in the lists, such as a
 * custom tag or an unusual cuisine, shows as it was written.
 */
import { hasMessage, t } from "./i18n.ts";
import type { AppLanguage } from "./language.ts";
import { normalizeUnit } from "../units.ts";

const slug = (value: string) => value.trim().toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

function lookup(prefix: string, value: string, language?: AppLanguage, values?: Record<string, unknown>) {
  const key = `${prefix}.${slug(value)}`;
  return hasMessage(key) ? t(key, values, language) : value;
}

/** "Lunch" → "Almoço". Also used for the category ("Other" → "Outra"). */
export const mealLabel = (value: string, language?: AppLanguage) => lookup("meal", value, language);

/** "Gluten-free" → "Sem glúten". */
export const dietLabel = (value: string, language?: AppLanguage) => lookup("diet", value, language);

/** "Eggs" → "Ovos". */
export const allergenLabel = (value: string, language?: AppLanguage) => lookup("allergen", value, language);

/** "No eggs" → "Sem ovos" (Library's allergen filter). */
export const allergenFreeLabel = (value: string, language?: AppLanguage) => {
  const key = `allergenFree.${slug(value)}`;
  return hasMessage(key) ? t(key, undefined, language) : t("allergenFree.other", { allergen: value }, language);
};

/** "Italian" → "Italiana"; an unknown cuisine shows as written. */
export const cuisineLabel = (value: string, language?: AppLanguage) => lookup("cuisine", value, language);

/** A unit as it reads next to an amount: "tsp" → "col. chá", "clove" → "dentes" for 2. */
export function unitLabel(unit: string, amount: number | null = null, language?: AppLanguage) {
  if (!unit) return "";
  const canonical = normalizeUnit(unit);
  const key = `unit.${slug(canonical)}`;
  return hasMessage(key) ? t(key, { count: amount ?? 1 }, language) : unit;
}
