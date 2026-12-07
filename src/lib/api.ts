import type { RecipeTranslation } from "./recipe";
import { serverText, t } from "./i18n";
import { currentLanguage } from "./language";

/** An error from the API: the message in the reader's language, and the server's own text. */
export class ApiError extends Error {
  original: string;
  constructor(original: string) {
    super(serverText(original));
    this.original = original;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  const response = await fetch(path, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      // The language the app shows, for server text and emails (DESIGN.md 2.9).
      "X-Recipetor-Language": currentLanguage(),
      ...(headers as Record<string, string> | undefined),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : t("common.somethingWrong");
    throw new ApiError(message);
  }
  return body as T;
}

export async function uploadImage(
  path: string,
  file: Blob,
  token: string | null,
  contentType = "image/jpeg",
): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      "X-Recipetor-Language": currentLanguage(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : t("common.uploadFailed");
    throw new ApiError(message);
  }
  return body;
}

export type Child = { id: string; displayName: string; createdAt: string };

export type ClassSummary = {
  id: string;
  name: string;
  description: string;
  joinMode: "approve" | "open";
  joinCodeActive: boolean;
  accepting: boolean;
  archived: boolean;
  role: "admin" | "parent" | null;
  status: "pending" | "approved" | "declined" | "removed" | null;
  pendingApprovals: number;
  memberCount: number;
  openCookAlongs: number;
  createdAt: string;
  joinCode?: string;
  joinLink?: string;
  children?: Child[];
  declineMessage?: string | null;
};

export type ClassMember = {
  id: string;
  userId: string;
  role: "admin" | "parent";
  status: string;
  email: string;
  displayName: string | null;
  children: Child[];
  createdAt: string;
};

export type JoinRequest = ClassMember & { declineMessage: string | null };

export type CookAlong = {
  id: string;
  classId: string;
  title: string;
  prompt: string;
  dueDate: string | null;
  status: "open" | "closed";
  postCount: number;
  isAdmin: boolean;
  createdAt: string;
};

export type ClassPost = {
  id: string;
  cookAlongId: string;
  classId: string;
  recipeId: string;
  recipeTitle: string;
  recipeImageUrl: string | null;
  recipeVisibility: "private" | "class" | "public";
  childId: string;
  childName: string;
  note: string;
  hidden: boolean;
  photoUrl: string | null;
  isMine: boolean;
  canDelete: boolean;
  canHide: boolean;
  createdAt: string;
  cookAlongTitle?: string;
};

export type PublicRecipe = {
  id: string;
  title: string;
  description: string;
  category: string;
  cuisine: string;
  mealTypes: string[];
  dietTags: string[];
  allergenTags: string[];
  prepTimeMinutes: number;
  baseServings: number | null;
  imageUrl: string | null;
  ingredients: Array<{ amount: number | null; unit: string; name: string; nutrition?: unknown }>;
  steps: string[];
  nutritionPerPortion: unknown;
  ratingAvg: number;
  ratingCount: number;
  sourceUrl: string | null;
  sourceCredit: string | null;
  /** The adder's display name, or "a Recipetor family"; null for old recipes nobody added (DESIGN.md 4.2). */
  addedBy?: string | null;
  sharedBy: string;
  createdAt: string;
  updatedAt: string;
  isFavorite?: boolean;
  /** The videos it was found in, in the order they were added, with who added each (DESIGN.md 4.2.1). */
  sources?: Array<{ url: string; addedAt: string | null; addedBy: string | null }>;
  /** Everyone who added one of its videos, in order, each once (DESIGN.md 4.2). */
  addedByNames?: string[];
  /** The language it was written in, and its text in the other languages (DESIGN.md 2.9). Lists carry titles and descriptions only. */
  originalLang?: string | null;
  translations?: Partial<Record<"en" | "pt-BR", Partial<RecipeTranslation>>>;
};

export type Notification = {
  id: string;
  type: string;
  classId: string | null;
  memberId: string | null;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
};
