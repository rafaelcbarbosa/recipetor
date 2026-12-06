/**
 * Languages (DESIGN.md 2.9): the app follows the phone or browser language (any Portuguese → pt-BR,
 * anything else → en), and recipes show in the reader's language when a translation exists.
 * The You › Language setting and the interface strings in src/i18n are not built yet.
 */
import { useEffect, useState } from "react";
import type { RecipeTranslation } from "./recipe";

export type AppLanguage = "en" | "pt-BR";

/** The reader's language from the phone or browser settings. */
export function readerLanguage(languages: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language]): AppLanguage {
  // The first language the app has, in the person's order of preference: en-US, en, pt → English.
  for (const code of languages) {
    if (/^pt(-|_|$)/i.test(code ?? "")) return "pt-BR";
    if (/^en(-|_|$)/i.test(code ?? "")) return "en";
  }
  return "en";
}

/** The reader's language, updating when the phone or browser language changes. */
export function useReaderLanguage(): AppLanguage {
  const [language, setLanguage] = useState<AppLanguage>(() => readerLanguage());
  useEffect(() => {
    const update = () => setLanguage(readerLanguage());
    window.addEventListener("languagechange", update);
    return () => window.removeEventListener("languagechange", update);
  }, []);
  return language;
}

const base = (code: string) => code.split(/[-_]/)[0].toLowerCase();

/** A language's name in another language: "Portuguese", "inglês". */
export function languageName(code: string, inLanguage: AppLanguage): string {
  try {
    return new Intl.DisplayNames([inLanguage], { type: "language" }).of(base(code)) ?? code;
  } catch {
    return code;
  }
}

/** The line under a translated recipe's meta (DESIGN.md 2.9, 4.2). */
export function translationNote(from: string, reader: AppLanguage, showingOriginal: boolean) {
  const name = languageName(from, reader);
  if (reader === "pt-BR") {
    // Every language name is masculine in Portuguese: "do inglês", "do espanhol".
    return { text: `Traduzida do ${name}`, action: showingOriginal ? "Ver tradução" : "Ver original" };
  }
  return { text: `Translated from ${name}`, action: showingOriginal ? "Show translation" : "Show original" };
}

type Localizable = {
  title: string;
  description?: string;
  ingredients?: { name: string }[];
  steps?: string[];
  originalLang?: string | null;
  translations?: Partial<Record<AppLanguage, Partial<RecipeTranslation>>>;
};

/**
 * The recipe in the reader's language, and the language it was translated from (null when it is
 * shown as written: already in the reader's language, or with no translation). Amounts, units and
 * everything else stay as they are; a list that doesn't line up is left in the original.
 */
export function localizeRecipe<T extends Localizable>(recipe: T, reader: AppLanguage): { recipe: T; from: string | null } {
  const from = recipe.originalLang;
  const text = recipe.translations?.[reader];
  if (!from || base(from) === base(reader) || !text?.title) return { recipe, from: null };
  const names = text.ingredients;
  const steps = text.steps;
  return {
    from,
    recipe: {
      ...recipe,
      title: text.title,
      description: text.description ?? recipe.description,
      ingredients:
        recipe.ingredients && names && names.length === recipe.ingredients.length
          ? recipe.ingredients.map((item, index) => ({ ...item, name: names[index] }))
          : recipe.ingredients,
      steps: recipe.steps && steps && steps.length === recipe.steps.length ? steps : recipe.steps,
    },
  };
}
