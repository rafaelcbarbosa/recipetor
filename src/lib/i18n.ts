/**
 * Interface text (DESIGN.md 2.9): every string lives in src/i18n/<language>.json, keyed by meaning,
 * as an ICU message. `t()` reads the current language; components use `useT()` so they redraw
 * when You › Language changes. Numbers and dates go through Intl in the same language.
 */
import { createElement, useMemo, type ReactNode } from "react";
import en from "../i18n/en.json" with { type: "json" };
import ptBR from "../i18n/pt-BR.json" with { type: "json" };
import { currentLanguage, useReaderLanguage, type AppLanguage } from "./language.ts";
import { formatMessage, formatParts, type MessageValues } from "./messageFormat.ts";

export type MessageKey = keyof typeof en;

const catalogs: Record<AppLanguage, Record<string, string>> = { en, "pt-BR": ptBR };

/** The message in the language given (the current one by default); English when it is missing. */
export function t(key: MessageKey, values?: MessageValues, language: AppLanguage = currentLanguage()): string {
  const message = catalogs[language][key] ?? catalogs.en[key] ?? key;
  return formatMessage(message, values, language);
}

/** Like t, but values can be React nodes: "Translated from Portuguese · <b>Show original</b>". */
export function tParts(key: MessageKey, values?: MessageValues, language: AppLanguage = currentLanguage()): unknown[] {
  const message = catalogs[language][key] ?? catalogs.en[key] ?? key;
  return formatParts(message, values, language);
}

/** True when the key exists (for text built from data, such as a tag name). */
export function hasMessage(key: string): key is MessageKey {
  return key in catalogs.en;
}

/**
 * The server answers in English. Its messages are in the catalogs too, under "server.*" with the
 * server's exact English text, so the app shows them in the reader's language. A message the
 * catalog doesn't have (one with a name or number in it) shows as sent.
 */
let serverKeys: Map<string, MessageKey> | null = null;
export function serverText(message: string, language?: AppLanguage): string;
export function serverText(message: string | null | undefined, language?: AppLanguage): string | undefined;
export function serverText(message: string | null | undefined, language: AppLanguage = currentLanguage()) {
  if (message == null) return undefined;
  if (!serverKeys) {
    serverKeys = new Map();
    for (const [key, text] of Object.entries(catalogs.en)) if (key.startsWith("server.")) serverKeys.set(text, key as MessageKey);
  }
  const text = message.trim();
  // A failed import: "Extraction failed: This post is private or unavailable."
  const failed = text.match(/^Extraction failed: (.+)$/s);
  if (failed) return t("server.extractionFailed", { reason: serverText(failed[1], language) }, language);
  const key = serverKeys.get(text);
  return key ? t(key, undefined, language) : message;
}

export type Translate = ((key: MessageKey, values?: MessageValues) => string) & {
  language: AppLanguage;
  /** The message as React children, for values that are elements (a bold word, a link). */
  parts: (key: MessageKey, values?: MessageValues) => ReactNode[];
  /** Like parts, and <b>…</b> in the message becomes <strong> (instructions that name buttons). */
  rich: (key: MessageKey, values?: MessageValues) => ReactNode[];
};

function bold(parts: unknown[]): ReactNode[] {
  const out: ReactNode[] = [];
  parts.forEach((part, index) => {
    if (typeof part !== "string") {
      out.push(part as ReactNode);
      return;
    }
    part.split(/<b>(.*?)<\/b>/g).forEach((piece, i) => {
      if (i % 2 === 1) out.push(createElement("strong", { key: `${index}-${i}` }, piece));
      else if (piece) out.push(piece);
    });
  });
  return out;
}

export function translator(language: AppLanguage): Translate {
  const translate = ((key: MessageKey, values?: MessageValues) => t(key, values, language)) as Translate;
  translate.language = language;
  translate.parts = (key, values) => tParts(key, values, language) as ReactNode[];
  translate.rich = (key, values) => bold(tParts(key, values, language));
  return translate;
}

/** The interface text in the reader's language, redrawing when it changes. */
export function useT(): Translate {
  const language = useReaderLanguage();
  return useMemo(() => translator(language), [language]);
}

// Numbers and dates (DESIGN.md 2.9): "4,6" and "1.420 kcal" in Portuguese, "12 dez." for dates.

const numberFormats = new Map<string, Intl.NumberFormat>();

export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}, language: AppLanguage = currentLanguage()) {
  const id = `${language}|${JSON.stringify(options)}`;
  let format = numberFormats.get(id);
  if (!format) {
    format = new Intl.NumberFormat(language, options);
    numberFormats.set(id, format);
  }
  return format.format(value);
}

export function formatDate(date: Date, options: Intl.DateTimeFormatOptions, language: AppLanguage = currentLanguage()) {
  return date.toLocaleDateString(language, options);
}

export function formatTime(date: Date, options: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" }, language: AppLanguage = currentLanguage()) {
  return date.toLocaleTimeString(language, options);
}

/** A list in the current language: "a, b and c" / "a, b e c". */
export function formatList(items: string[], language: AppLanguage = currentLanguage()) {
  return new Intl.ListFormat(language, { style: "long", type: "conjunction" }).format(items);
}
