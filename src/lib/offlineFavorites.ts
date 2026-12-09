/**
 * Favorites changed while offline (DESIGN.md 5.4): kept on this device, per account, and sent when the
 * app is back online. Each entry is the state the person last chose, so toggling twice offline sends
 * only the final state, and sending it again is harmless (the server's add and remove are idempotent).
 */
const KEY = "recipetor_pending_favorites";

/** recipeId → favorited. */
export type PendingFavorites = Record<string, boolean>;
export type PendingState = { userId: string | null; items: PendingFavorites };

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

function storage(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

export function readPending(store: Storage | null = storage()): PendingState {
  try {
    const parsed = JSON.parse(store?.getItem(KEY) ?? "null") as PendingState | null;
    if (parsed && typeof parsed === "object" && parsed.items && typeof parsed.items === "object") {
      return { userId: typeof parsed.userId === "string" ? parsed.userId : null, items: { ...parsed.items } };
    }
  } catch {
    // A damaged entry is dropped.
  }
  return { userId: null, items: {} };
}

export function writePending(state: PendingState, store: Storage | null = storage()) {
  if (!store) return;
  if (!state.userId || Object.keys(state.items).length === 0) store.removeItem(KEY);
  else store.setItem(KEY, JSON.stringify(state));
}

/** The queued changes that belong to this account (none for anyone else on the device). */
export function pendingFor(state: PendingState, userId: string | null | undefined): PendingFavorites {
  return userId && state.userId === userId ? state.items : {};
}

/** Queue a change for this account, replacing whatever another account had left. */
export function withChange(state: PendingState, userId: string, recipeId: string, favorite: boolean): PendingState {
  const items = state.userId === userId ? state.items : {};
  return { userId, items: { ...items, [recipeId]: favorite } };
}

/** Drop a change once the server has it (or has refused it for good). */
export function withoutChange(state: PendingState, recipeId: string, favorite?: boolean): PendingState {
  if (!(recipeId in state.items)) return state;
  // A newer choice made while this one was being sent stays queued.
  if (favorite !== undefined && state.items[recipeId] !== favorite) return state;
  const items = { ...state.items };
  delete items[recipeId];
  return { ...state, items };
}

/** The favorites list as the person sees it: the server's list with the queued changes on top. */
export function applyPending(favorites: string[], pending: PendingFavorites): string[] {
  const result = new Set(favorites);
  for (const [recipeId, favorite] of Object.entries(pending)) {
    if (favorite) result.add(recipeId);
    else result.delete(recipeId);
  }
  return [...result];
}

/** True when a favorite request should be queued instead of reported as failed: no answer, or the server is down. */
export function shouldQueue(outcome: { status?: number; networkError?: boolean }) {
  return Boolean(outcome.networkError) || (outcome.status !== undefined && outcome.status >= 500);
}
