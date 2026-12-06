/**
 * Languages (DESIGN.md 2.9): the app follows the phone or browser language (the first of English or
 * Portuguese in its list), and recipes show in the reader's language when a translation exists.
 * You › Language overrides it, saved on the device and, signed in, on the account. The interface
 * strings in src/i18n are not built yet, so the setting changes recipe text only for now.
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

/** You › Language: a language, or null for "Same as phone". */
export type LanguageSetting = AppLanguage | null;

const SETTING_KEY = "recipetor_language";
const listeners = new Set<() => void>();

function storedSetting(): LanguageSetting {
  try {
    const value = localStorage.getItem(SETTING_KEY);
    return value === "en" || value === "pt-BR" ? value : null;
  } catch {
    return null;
  }
}

let setting: LanguageSetting = typeof localStorage === "undefined" ? null : storedSetting();

export function languageSetting(): LanguageSetting {
  return setting;
}

/** Changes the setting at once, everywhere in the app, and keeps it on this device. */
export function setLanguageSetting(value: LanguageSetting) {
  if (value === setting) return;
  setting = value;
  try {
    if (value) localStorage.setItem(SETTING_KEY, value);
    else localStorage.removeItem(SETTING_KEY);
  } catch {
    // Private mode: the choice lasts until the app is closed.
  }
  listeners.forEach((listener) => listener());
}

/** The language the app shows: the setting, or else the phone's. */
export function currentLanguage(): AppLanguage {
  return setting ?? readerLanguage();
}

/** The reader's language, updating when the setting or the phone or browser language changes. */
export function useReaderLanguage(): AppLanguage {
  const [language, setLanguage] = useState<AppLanguage>(() => currentLanguage());
  useEffect(() => {
    const update = () => setLanguage(currentLanguage());
    update();
    listeners.add(update);
    window.addEventListener("languagechange", update);
    return () => {
      listeners.delete(update);
      window.removeEventListener("languagechange", update);
    };
  }, []);
  // <html lang> follows the current language (DESIGN.md 2.9).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return language;
}

/** The setting for You › Language, updating when it changes. */
export function useLanguageSetting(): LanguageSetting {
  const [value, setValue] = useState<LanguageSetting>(() => setting);
  useEffect(() => {
    const update = () => setValue(setting);
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);
  return value;
}

/** Language names are always written in their own language (DESIGN.md 2.9). */
export const LANGUAGE_OPTIONS: { value: LanguageSetting; label: string }[] = [
  { value: null, label: "Same as phone" },
  { value: "en", label: "English" },
  { value: "pt-BR", label: "Português (Brasil)" },
];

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
