export const IMPORT_SOURCES: string;
export const IMPORT_LINK_ERROR: string;
export function canonicalSourceUrl(url: URL): string | null;
export function canonicalImportUrl(input: unknown): string | null;
export function isInstagramShareLink(link: string): boolean;
export function checkImportLink(input: string): { url: string } | { error: string; code: "empty" | "incomplete" | "unsupported" };
export function findImportLink(text: string): string;
