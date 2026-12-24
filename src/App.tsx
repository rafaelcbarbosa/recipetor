import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { currentLanguage, languageSetting, localizeRecipe, readerLanguage, setLanguageSetting, useReaderLanguage, type LanguageSetting } from "./lib/language";
import "./App.css";
import {
  ACCOUNT_PATHS,
  accountRedirect,
  isAccountPage,
  isFlatPage,
  parseRoute,
  TAB_ROOTS,
  useEdgeSwipeBack,
  useNavigation,
  useScrollMemory,
  type AccountCodeKind,
  type AccountPageName,
  type Route,
  type TabId,
} from "./lib/useRoute";
import { useWideLayout } from "./lib/useWideLayout";
import { applyUpdate, useUpdateReady } from "./lib/appUpdate";
import { refreshPush, setIconBadge, turnOffPush } from "./lib/push";
import { ALLERGENS, matchesRecipe } from "../shared/recipe-filter.js";
import { RecipeEditScreen, type EditLeave, type RecipeEditSave, type RecipeImageChange } from "./features/RecipeEditScreen";
import { RecipeDetail } from "./features/RecipeDetail";
import { QueueSections, QueueStatusCard, queueRowId } from "./features/QueueSections";
import {
  CodeScreen,
  CreateAccountScreen,
  ForgotPasswordScreen,
  ProfileScreen,
  SignInScreen,
  type AccountError,
  type ProfileChanges,
} from "./features/AccountScreens";
import { DeleteAccountSheet } from "./features/DeleteAccountSheet";
import { HistoryScreen } from "./features/HistoryScreen";
import { YouScreen } from "./features/YouScreen";
import {
  checkImportLink,
  draftKey,
  emptyIngredient,
  emptyStep,
  sharedLinkFrom,
  type RecipeFormValues,
} from "./lib/recipeForm";
import {
  Alert,
  Button,
  isModalOpen,
  MultilineRow,
  Row,
  ConnectionBanner,
  UpdateBanner,
  ChipRow,
  EmptyState as EmptyStateV2,
  FieldBox,
  FilterChip,
  RecipeRow as RecipeRowV2,
  SearchField,
  Section,
  SkeletonRows,
  LargeTitleHeader,
  PullToRefresh,
  Toast,
  Segmented,
  TabBar,
  ToggleChip,
  BackLabelContext,
  HideBackContext,
  Sidebar,
  BuildLabel,
  StatusBarFade,
} from "./ui";
import { ClassesScreen } from "./features/ClassesScreen";
import { ClassDetailScreen } from "./features/ClassDetail";
import { DiscoverScreen } from "./features/DiscoverScreen";
import { PublicRecipeScreen, type RecipeView } from "./features/PublicRecipeScreen";
import { JoinScreen } from "./features/JoinScreen";
import { CreateClassScreen, JoinClassScreen } from "./features/ClassFormScreens";
import { NotificationsScreen } from "./features/NotificationsScreen";
import { PrivacyScreen } from "./features/PrivacyScreen";
import { ShareSetupScreen } from "./features/ShareSetupScreen";
import { VisibilitySheet } from "./features/RecipeTools";
import { OriginalVideosScreen } from "./features/OriginalVideosScreen";
import { serverText, useT } from "./lib/i18n";
import { allergenFreeLabel, cuisineLabel, dietLabel, mealLabel } from "./lib/tags";
import {
  addedByName,
  recipeBaseServings,
  recipeSubtitle,
  shortenUrl,
  type HistoryEntry,
  type Recipe,
} from "./lib/recipe";
import { failureReason, type QueueJob } from "./lib/queue";
import {
  pendingFor,
  readPending,
  shouldQueue,
  withChange,
  withoutChange,
  writePending,
  type PendingState,
} from "./lib/offlineFavorites";

type ImportJob = {
  id: string;
  status: string;
  stage: string;
  kind?: "text" | "link";
  stageLabel?: string | null;
  progress: number;
  error?: string | null;
  errorMessage?: string | null;
  recipeId?: string | null;
};

type User = { id: string; email: string; displayName?: string | null; isSiteAdmin?: boolean; language?: LanguageSetting };
/** The email code being waited for, and where it was sent (DESIGN.md 4.7.1). */
type AccountCode = { kind: AccountCodeKind; email: string };
type AddMode = "link" | "text";
type FailureDialogState = { jobId: string; message: string; url?: string; title?: string };
type ServerState = "checking" | "ready" | "extractor-missing" | "offline";

const MEAL_OPTIONS = ["Breakfast", "Lunch", "Dinner", "Dessert", "Snack"];
const DIET_OPTIONS = ["Vegan", "Vegetarian", "Gluten-free", "Low-carb", "Dairy-free", "Pescatarian", "High-protein"];
const REQUEST_TIMEOUT_MS = 20_000;
const RECIPE_TEXT_MAX_CHARS = 12_000;
const QUEUE_POLL_MS = 2000;
const QUEUE_POLL_MAX_MS = 15_000;
// Read once at load, before the router sees the URL: the OS opens /share with the shared text.
const SHARED_LINK: string | null = (() => {
  if (typeof window === "undefined" || window.location.pathname !== "/share") return null;
  const link = sharedLinkFrom(new URLSearchParams(window.location.search));
  // The share target opens the Add tab with the link pre-filled (DESIGN.md 4.5).
  window.history.replaceState(null, "", "/add");
  return link;
})();

/** Kept for the browser session, so going to read the email and coming back to a reloaded page still works. */
const ACCOUNT_CODE_KEY = "recipetor_account_code";
function readAccountCode(): AccountCode | null {
  try {
    return JSON.parse(sessionStorage.getItem(ACCOUNT_CODE_KEY) ?? "null") as AccountCode | null;
  } catch {
    return null;
  }
}

/** New recipe starts with one empty ingredient and one empty step (DESIGN.md 4.6). */
function manualFormInitial(): RecipeFormValues {
  return {
    title: "",
    category: "Dinner",
    cuisine: "",
    servings: null,
    prep: "",
    description: "",
    steps: [emptyStep()],
    ingredients: [emptyIngredient()],
    allergens: [],
    links: [],
  };
}

/** Edit starts from the saved recipe; each ingredient remembers its row (`from`) for the server. */
function editFormInitial(recipe: Recipe): RecipeFormValues {
  const jobs = recipe.stepJobs ?? [];
  return {
    title: recipe.title,
    category: recipe.category,
    cuisine: recipe.cuisine ?? "",
    servings: recipe.basePortions ?? null,
    prep: recipe.prepTimeMinutes != null ? String(recipe.prepTimeMinutes) : "",
    description: recipe.description ?? "",
    steps: (recipe.steps ?? []).map((text, index) => ({ key: draftKey(), text, job: jobs[index] ?? "" })),
    ingredients: (recipe.ingredients ?? []).map((item, index) => ({
      key: draftKey(),
      amount: item.amount != null ? String(item.amount) : "",
      unit: item.unit ?? "",
      name: item.name,
      kcal: "",
      from: index,
    })),
    allergens: recipe.allergenTags ?? [],
    links: recipe.sourceUrls ?? [],
  };
}

/** Who added each saved link, for "Added by {name}" on Edit's Original videos rows (DESIGN.md 4.2.1). */
function linkAddersOf(recipe: Recipe): Record<string, string> {
  const adders: Record<string, string> = {};
  (recipe.sourceUrls ?? []).forEach((url, index) => {
    const adder = recipe.sourceAddedBy?.[index];
    if (adder) adders[url] = addedByName(adder);
  });
  return adders;
}

/** Tab bar (DESIGN.md 3.1): Add sits in the center, drawn as an orange capsule, and is a normal tab. */
const TAB_ITEMS: Array<{ id: TabId; icon: "book-open" | "compass" | "plus" | "users" | "circle-user" }> = [
  { id: "library", icon: "book-open" },
  { id: "discover", icon: "compass" },
  { id: "add", icon: "plus" },
  { id: "classes", icon: "users" },
  { id: "you", icon: "circle-user" },
];

/** The recipe hero is 300 px under the status bar (DESIGN.md 3.13); the fade waits until it scrolls past. */
const HERO_SCROLL = 300;

function App() {
  const t = useT();
  const nav = useNavigation({
    // Back from Recipe › Edit or Add › New recipe asks first about unsaved changes (DESIGN.md 4.6).
    screenBack: () => {
      if (!editorShown) return false;
      if (editLeave.current) editLeave.current(() => closeEditor({ animate: false }));
      else closeEditor({ animate: false });
      return true;
    },
    libraryBack: () => {
      if (detail && showPosts) closePosts();
      else if (detail) closeDetail();
      else return false;
      return true;
    },
    librarySubOpen: () => Boolean(detail),
    libraryPopToRoot: () => {
      closeDetailSheets();
      setShowPosts(false);
      setDetail(null);
    },
  });
  const { route, navigate } = nav;
  /** Tab badges (DESIGN.md 3.1): join requests in classes you admin, and unread notifications. */
  const [classBadge, setClassBadge] = useState(0);
  const [youBadge, setYouBadge] = useState(0);
  /** The recipe whose "Who can see it" sheet is open (from Library or a shared recipe). */
  const [visibilityRecipe, setVisibilityRecipe] = useState<Recipe | null>(null);
  /** Original videos (DESIGN.md 4.2.1), pushed over Recipe detail in Library. */
  const [showPosts, setShowPosts] = useState(false);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("recipetor_token"));
  const [user, setUser] = useState<User | null>(null);
  /** The password step of Delete account (DESIGN.md 4.7.1). */
  const [deletingAccount, setDeletingAccount] = useState(false);
  /** The account pages under You (DESIGN.md 4.7.1): the email they share, and the code being waited for. */
  const [accountEmail, setAccountEmail] = useState("");
  const [accountCode, setAccountCode] = useState<AccountCode | null>(readAccountCode);
  const onAccountPage = !nav.outside && isAccountPage(route.name);
  /** Where signing in returns to: an invite or shared recipe outside the tabs, or an open recipe form. */
  const [signInReturn, setSignInReturn] = useState<{ tab: TabId; outside: string | null } | null>(null);
  /** Set when + was tapped signed out: open Add once the person has signed in (DESIGN.md 4.5). */
  const [addAfterSignIn, setAddAfterSignIn] = useState(false);
  /** A recipe whose heart was tapped while signed out: favorited once they are signed in (DESIGN.md 4.13). */
  const [favoriteAfterSignIn, setFavoriteAfterSignIn] = useState<Recipe | null>(null);
  const [notice, setNoticeText] = useState("");
  /** The toast shows an alert icon for failures and a check otherwise. */
  const [noticeError, setNoticeError] = useState(false);
  const setNotice = useCallback((text: string, error = false) => {
    setNoticeError(error);
    setNoticeText(text);
    setNoticeRecipe(null);
  }, []);
  const failNotice = useCallback((text: string) => setNotice(text, true), [setNotice]);
  /** A recipe the current toast opens when tapped ("Recipe ready: …"). */
  const [noticeRecipe, setNoticeRecipe] = useState<Recipe | null>(null);
  const [serverState, setServerState] = useState<ServerState>("checking");
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  /** Favorites changed while offline, waiting to be sent (DESIGN.md 5.4). Kept on the device. */
  const [pendingState, setPendingState] = useState<PendingState>(readPending);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);

  const [query, setQuery] = useState("");
  const [mealFilters, setMealFilters] = useState<string[]>([]);
  const [cuisineFilters, setCuisineFilters] = useState<string[]>([]);
  const [dietFilters, setDietFilters] = useState<string[]>([]);
  const [allergenFilters, setAllergenFilters] = useState<string[]>([]);
  const [recipesLoaded, setRecipesLoaded] = useState(false);

  /** The Favorites toggle chip in Library (DESIGN.md 3.7, 4.1). */
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [addError, setAddError] = useState("");
  const [detail, setDetail] = useState<Recipe | null>(null);
  const [servings, setServings] = useState<number | null>(null);
  const [localTags, setLocalTags] = useState<Record<string, string[]>>({});

  /** A queue job the Add sheet scrolls to once it is listed (link already in the queue, DESIGN.md 4.5). */
  const [scrollToJob, setScrollToJob] = useState<string | null>(null);

  const [failureDialog, setFailureDialog] = useState<FailureDialogState | null>(null);
  /** Add › New recipe (DESIGN.md 4.6): the failed job it is for, and the form's starting values. */
  const [manualSheet, setManualSheet] = useState<{
    jobId: string;
    url: string;
    thumbnailUrl: string | null;
    initial: RecipeFormValues;
  } | null>(null);

  const [instagramLink, setInstagramLink] = useState(SHARED_LINK ?? "");
  /** A link shared from Instagram, Facebook or TikTok goes straight into the queue once Add is open and signed in (DESIGN.md 4.5). */
  const sharedLinkPending = useRef(Boolean(SHARED_LINK));
  const [isSubmitting, setIsSubmitting] = useState(false);

  /** Recipe › Edit (DESIGN.md 4.6): the recipe and the form's starting values, built once when it opens. */
  const [editScreen, setEditScreen] = useState<{ recipe: Recipe; initial: RecipeFormValues } | null>(null);
  const editSheet = editScreen?.recipe ?? null;
  /** The open edit screen's "ask before leaving" (unsaved changes, DESIGN.md 3.10). */
  const editLeave = useRef<EditLeave | null>(null);
  const editorOpen = Boolean(editScreen) || Boolean(manualSheet);
  /** Hidden, not closed, while signing in again, so unsaved changes are kept. */
  const editorShown = editorOpen && !onAccountPage;

  const [addMode, setAddMode] = useState<AddMode>("link");
  const [recipeText, setRecipeText] = useState("");
  const [isSubmittingText, setIsSubmittingText] = useState(false);

  const handledCompletions = useRef<Set<string>>(new Set());
  const knownRecipes = useRef<Map<string, Recipe>>(new Map());
  const queueLoadedAt = useRef<number | null>(null);

  const apiFetch = useCallback(
    async (path: string, options: RequestInit = {}) => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        // The language the app shows, for server text and emails (DESIGN.md 2.9).
        "X-Recipetor-Language": currentLanguage(),
        ...((options.headers as Record<string, string> | undefined) ?? {}),
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      try {
        const response = await fetch(path, {
          ...options,
          headers,
          signal: options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        setIsOffline(response.status >= 500 || response.headers.get("X-Recipetor-Cache") === "offline");
        return response;
      } catch (error) {
        setIsOffline(true);
        throw error;
      }
    },
    [token],
  );

  const openRecipeById = useCallback(
    async (recipeId: string) => {
      navigate("/");
      try {
        const response = await apiFetch(`/api/recipes/${recipeId}`);
        if (!response.ok) return;
        const data = (await response.json()) as { recipe: Recipe };
        nav.mark("push");
        setDetail(data.recipe);
        setServings(data.recipe.baseServings ?? data.recipe.basePortions ?? null);
      } catch {
        // The recipe may have been made private.
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiFetch, navigate],
  );

  useEffect(() => {
    if (!token) {
      setClassBadge(0);
      setYouBadge(0);
      return;
    }
    let cancelled = false;
    apiFetch("/api/classes")
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as {
          classes?: Array<{ pendingApprovals?: number; role?: string }>;
          unread?: number;
        };
        if (cancelled) return;
        let count = 0;
        for (const item of data.classes ?? []) {
          if (item.role === "admin") count += item.pendingApprovals ?? 0;
        }
        setClassBadge(count);
        setYouBadge(data.unread ?? 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, route.name]);

  const refreshQueue = useCallback(async () => {
    if (queueLoadedAt.current == null) queueLoadedAt.current = Date.now();
    try {
      const response = await apiFetch("/api/recipes/import/queue");
      if (!response.ok) return false;
      const data = (await response.json()) as { jobs?: QueueJob[] };
      setQueueJobs(data.jobs ?? []);
      return true;
    } catch {
      // Queue refresh is best effort; the offline banner handles the UI.
      return false;
    }
  }, [apiFetch]);

  useEffect(() => {
    if (token) localStorage.setItem("recipetor_token", token);
    else localStorage.removeItem("recipetor_token");
    if (token) void refreshPush(token);
  }, [token]);

  // The unread count on the app icon (DESIGN.md 5.6); cleared when signed out.
  useEffect(() => {
    setIconBadge(token ? youBadge : 0);
  }, [token, youBadge]);

  // A tapped notification opens its page in this window (DESIGN.md 5.6).
  const openFromNotification = useRef(nav.openInHomeTab);
  openFromNotification.current = nav.openInHomeTab;
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; path?: string } | null;
      if (data?.type === "OPEN" && typeof data.path === "string" && data.path.startsWith("/")) openFromNotification.current(data.path);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 3) return;
    const timer = window.setTimeout(() => {
      void apiFetch("/api/events/search", {
        method: "POST",
        body: JSON.stringify({ term: term.slice(0, 80) }),
      }).catch(() => {
        // Search telemetry is best effort.
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [query, apiFetch]);

  const appOpenSent = useRef(false);
  useEffect(() => {
    if (appOpenSent.current) return;
    appOpenSent.current = true;
    void apiFetch("/api/events/app-open", { method: "POST" }).catch(() => {
      // Usage telemetry is best effort.
    });
  }, [apiFetch]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNoticeText(""), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const checkServer = useCallback(async () => {
    try {
      const response = await apiFetch("/api/health");
      if (!response.ok) throw new Error("Health check failed.");
      const health = (await response.json()) as { ok: boolean; extractorAvailable: boolean };
      setServerState(health.ok ? (health.extractorAvailable ? "ready" : "extractor-missing") : "offline");
    } catch {
      setServerState("offline");
    }
  }, [apiFetch]);

  useEffect(() => {
    void checkServer();
  }, [checkServer]);

  useEffect(() => {
    let active = true;
    async function load() {
      if (token) {
        try {
          const response = await apiFetch("/api/auth/me");
          // 401: the session ended; 404: the account no longer exists.
          if (response.status === 401 || response.status === 404) {
            if (active) {
              setToken(null);
              setUser(null);
              setRecipes((current) =>
                current.map((recipe) => ({ ...recipe, isFavorite: false, myRating: null, canDelete: false })),
              );
            }
            return;
          }
          if (response.ok) {
            const data = (await response.json()) as { user: User };
            if (active) {
              setUser(data.user);
              syncLanguage(data.user);
            }
          }
          // A 5xx keeps the existing session; the offline banner explains the outage.
        } catch {
          // Network failure: keep whatever we already have on screen.
          return;
        }
      } else if (active) {
        setUser(null);
      }

      try {
        const response = await apiFetch("/api/recipes");
        if (!response.ok) {
          if (active && response.status < 500) {
            failNotice(t("library.loadFailed"));
            setRecipesLoaded(true);
          }
          return;
        }
        const data = (await response.json()) as { recipes: Recipe[] };
        if (active) {
          setRecipes(data.recipes ?? []);
          setRecipesLoaded(true);
        }
      } catch {
        // Keep the current library; the offline banner handles the connection.
        return;
      }

      if (!token) {
        if (active) {
          setFavorites([]);
          setHistory([]);
        }
        return;
      }

      try {
        const [favoritesResponse, historyResponse] = await Promise.all([
          apiFetch("/api/favorites"),
          apiFetch("/api/history"),
        ]);
        if (active && favoritesResponse.ok) {
          const data = (await favoritesResponse.json()) as { favorites?: string[] };
          setFavorites(data.favorites ?? []);
        }
        if (active && historyResponse.ok) {
          const data = (await historyResponse.json()) as { history?: HistoryEntry[] };
          setHistory(data.history ?? []);
        }
      } catch {
        // Favorites and history are optional for the library view.
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [apiFetch, token]);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let delay = QUEUE_POLL_MS;
    async function tick() {
      const online = await refreshQueue();
      if (!active) return;
      delay = online ? QUEUE_POLL_MS : Math.min(delay * 2, QUEUE_POLL_MAX_MS);
      timer = window.setTimeout(tick, delay);
    }
    void tick();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [refreshQueue]);

  const wasOffline = useRef(isOffline);
  useEffect(() => {
    if (wasOffline.current && !isOffline) void checkServer();
    wasOffline.current = isOffline;
  }, [checkServer, isOffline]);

  useEffect(() => {
    function handleOffline() {
      setIsOffline(true);
    }
    function handleOnline() {
      setIsOffline(false);
      void refreshQueue();
      void checkServer();
    }
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [checkServer, refreshQueue]);

  useEffect(() => {
    knownRecipes.current = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  }, [recipes]);

  // Favorites changed offline (DESIGN.md 5.4): kept on the device, and sent in order once the app is
  // back online. A change the server refuses for good (the recipe is gone) is dropped.
  useEffect(() => writePending(pendingState), [pendingState]);
  const flushingFavorites = useRef(false);
  const [flushRetry, setFlushRetry] = useState(0);
  useEffect(() => {
    if (!user || isOffline || flushingFavorites.current) return;
    const entries = Object.entries(pendingFor(pendingState, user.id));
    if (entries.length === 0) return;
    flushingFavorites.current = true;
    let stopped = false;
    void (async () => {
      try {
        for (const [recipeId, favorite] of entries) {
          const result = await sendFavorite(recipeId, favorite);
          if (result === "queue") {
            stopped = true;
            return;
          }
          // The app's copy follows what the server now has, so nothing flips back once the queue empties.
          showFavorite(recipeId, result === "sent" ? favorite : !favorite);
          setPendingState((current) => withoutChange(current, recipeId, favorite));
        }
      } finally {
        flushingFavorites.current = false;
        // Changes made while these were being sent go out next.
        if (!stopped) setFlushRetry((count) => count + 1);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isOffline, pendingState, flushRetry]);

  // Add recipes that finish in the background, even when the user is on
  // another screen. This keeps the list and favorites current without a reload.
  useEffect(() => {
    const completed = queueJobs.filter(
      (job): job is QueueJob & { recipeId: string } =>
        job.status === "completed" &&
        Boolean(job.recipeId) &&
        !handledCompletions.current.has(job.id),
    );
    if (completed.length === 0) return;

    for (const job of completed) {
      handledCompletions.current.add(job.id);
      const isNewCompletion =
        queueLoadedAt.current == null || new Date(job.updatedAt).getTime() >= queueLoadedAt.current;

      const known = knownRecipes.current.get(job.recipeId);
      if (known) {
        if (job.isMine || known.isFavorite) {
          setFavorites((current) => (current.includes(known.id) ? current : [...current, known.id]));
        }
        if (job.isMine) {
          setHistory((current) =>
            current.some((entry) => entry.id === known.id)
              ? current
              : [{ ...known, action: "added", createdAt: job.updatedAt }, ...current],
          );
        }
        if (isNewCompletion && job.isMine) {
          setNotice(t("queue.recipeReady", { title: localizeRecipe(known, readerLanguage()).recipe.title }));
          setNoticeRecipe(known);
        }
        continue;
      }

      void (async () => {
        try {
          const response = await apiFetch(`/api/recipes/${job.recipeId}`);
          if (!response.ok) {
            handledCompletions.current.delete(job.id);
            return;
          }
          const data = (await response.json()) as { recipe: Recipe };
          const recipe = data.recipe;
          knownRecipes.current.set(recipe.id, recipe);
          setRecipes((current) =>
            current.some((item) => item.id === recipe.id) ? current : [recipe, ...current],
          );
          if (job.isMine || recipe.isFavorite) {
            setFavorites((current) => (current.includes(recipe.id) ? current : [...current, recipe.id]));
          }
          if (job.isMine) {
            setHistory((current) =>
              current.some((entry) => entry.id === recipe.id)
                ? current
                : [{ ...recipe, action: "added", createdAt: job.updatedAt }, ...current],
            );
          }
          if (isNewCompletion && job.isMine) {
            setNotice(t("queue.recipeReady", { title: localizeRecipe(recipe, readerLanguage()).recipe.title }));
            setNoticeRecipe(recipe);
          }
        } catch {
          handledCompletions.current.delete(job.id);
        }
      })();
    }
  }, [queueJobs, apiFetch]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || isModalOpen()) return;
      if (route.name === "library" && detail) nav.back();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const pendingFavorites = useMemo(() => pendingFor(pendingState, user?.id), [pendingState, user?.id]);
  /** Favorited as the person sees it: a change queued offline wins over the server's last answer. */
  const favoriteNow = useCallback(
    (id: string, serverFlag?: boolean) => pendingFavorites[id] ?? (favoriteSet.has(id) || Boolean(serverFlag)),
    [pendingFavorites, favoriteSet],
  );
  // Keep the photos of favorite recipes on the device, so they show offline too (DESIGN.md 5.4).
  useEffect(() => {
    if (isOffline || !user || !("serviceWorker" in navigator)) return;
    const urls = recipes
      .filter((recipe) => recipe.imageUrl?.startsWith("/media/") && favoriteNow(recipe.id, recipe.isFavorite))
      .map((recipe) => recipe.imageUrl as string);
    if (urls.length === 0) return;
    const timer = window.setTimeout(() => navigator.serviceWorker.controller?.postMessage({ type: "KEEP_MEDIA", urls }), 3000);
    return () => window.clearTimeout(timer);
  }, [recipes, favoriteNow, isOffline, user]);
  const activeJobs = useMemo(
    () => queueJobs.filter((job) => job.status === "pending" || job.status === "processing"),
    [queueJobs],
  );
  const ownJob = activeJobs.find((job) => job.isMine) ?? null;
  const failedJobs = useMemo(
    () => queueJobs.filter((job) => job.status === "failed" && !job.recipeId),
    [queueJobs],
  );
  const cuisineOptions = useMemo(
    () => Array.from(new Set(recipes.map((recipe) => recipe.cuisine).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b)),
    [recipes],
  );

  const visibleRecipes = useMemo(() => {
    const filters = { q: query, meals: mealFilters, cuisines: cuisineFilters, diets: dietFilters, allergens: allergenFilters };
    return recipes.filter(
      (recipe) =>
        (!favoritesOnly || favoriteNow(recipe.id, recipe.isFavorite)) &&
        matchesRecipe(recipe, filters),
    );
  }, [recipes, query, mealFilters, cuisineFilters, dietFilters, allergenFilters, favoritesOnly, favoriteNow]);

  // "Already queued" (DESIGN.md 4.5): once the job is listed in the Add sheet, scroll to it.
  useEffect(() => {
    if (!scrollToJob || route.name !== "add") return;
    const row = document.getElementById(queueRowId(scrollToJob));
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    setScrollToJob(null);
  }, [scrollToJob, route.name, queueJobs]);

  function recipeIsFavorite(recipe: Recipe) {
    return favoriteNow(recipe.id, recipe.isFavorite);
  }

  function patchRecipe(id: string, patch: Partial<Recipe>) {
    setRecipes((current) => current.map((recipe) => (recipe.id === id ? { ...recipe, ...patch } : recipe)));
    setDetail((current) => (current && current.id === id ? { ...current, ...patch } : current));
  }

  async function refreshLibrary() {
    try {
      const response = await apiFetch("/api/recipes");
      if (response.ok) {
        const data = (await response.json()) as { recipes?: Recipe[] };
        setRecipes(data.recipes ?? []);
        setRecipesLoaded(true);
      }
    } catch {
      // The connection banner explains a failed refresh.
    }
    await refreshQueue();
  }

  /** The Add tab, which holds the queue (DESIGN.md 4.4, 4.5). */
  function openAddTab() {
    if (!user) {
      sendToYouToAdd();
      return;
    }
    navigate(TAB_ROOTS.add);
    void refreshQueue();
  }

  /** Signed out, + and the Add recipe buttons go to the You tab, where people sign in (DESIGN.md 4.5). */
  function sendToYouToAdd() {
    setAddAfterSignIn(false);
    navigate(TAB_ROOTS.you);
    failNotice(t("add.signInNeeded"));
  }

  /** Opens an account page in the You tab (DESIGN.md 4.7.1), remembering what sign-in should return to. */
  function openAccountPage(page: AccountPageName) {
    if (!onAccountPage) setSignInReturn(nav.outside || editorOpen ? { tab: nav.tab, outside: nav.outside } : null);
    nav.openInHomeTab(ACCOUNT_PATHS[page]);
  }

  /** The sign-in buttons on the Add gate (a shared link): You › Sign in, then back to Add with the link. */
  function askToSignInForAdd(page: AccountPageName = "signIn") {
    setAddAfterSignIn(true);
    openAccountPage(page);
    failNotice(t("add.signInNeeded"));
  }

  /**
   * The server refuses new recipes without a verified account (401 or 403 with requiresVerification).
   * Sends the person to the You tab to sign in, or to the email code, and reports whether it did.
   */
  function accountNeededToAdd(response: Response, data: { requiresVerification?: boolean; email?: string }): boolean {
    if (response.status === 401) {
      sendToYouToAdd();
      return true;
    }
    if (response.status === 403 && data.requiresVerification) {
      setAccountCode({ kind: "verify", email: data.email ?? user?.email ?? "" });
      setAddAfterSignIn(true);
      openAccountPage("confirmEmail");
      failNotice(t("add.verifyNeeded"));
      return true;
    }
    return false;
  }

  function closeDetailSheets() {
    setVisibilityRecipe(null);
  }

  function openRecipe(recipe: Recipe) {
    // Recipe detail is pushed in Library (e.g. after a manual entry from the Add tab).
    if (route.name !== "library") navigate(TAB_ROOTS.library);
    nav.mark("push");
    setShowPosts(false);
    setDetail(recipe);
    setServings(recipeBaseServings(recipe));
    closeDetailSheets();
    void apiFetch("/api/events/recipe-view", {
      method: "POST",
      body: JSON.stringify({ recipeId: recipe.id }),
    }).catch(() => {
      // Usage telemetry is best effort.
    });
  }

  function closeDetail() {
    nav.mark("pop");
    setShowPosts(false);
    setDetail(null);
    closeDetailSheets();
  }

  function closePosts() {
    nav.mark("pop");
    setShowPosts(false);
  }

  // Signed in after tapping a heart while signed out: favorite that recipe (DESIGN.md 4.13).
  // Leaving the account pages without signing in forgets it.
  useEffect(() => {
    if (!favoriteAfterSignIn) return;
    if (!user) {
      if (!onAccountPage) setFavoriteAfterSignIn(null);
      return;
    }
    const recipe = favoriteAfterSignIn;
    setFavoriteAfterSignIn(null);
    patchRecipe(recipe.id, { isFavorite: true });
    setFavorites((current) => (current.includes(recipe.id) ? current : [...current, recipe.id]));
    void apiFetch("/api/favorites", { method: "POST", body: JSON.stringify({ recipeId: recipe.id }) })
      .then((response) => {
        if (!response.ok) throw new Error(t("favorites.failed"));
        // The Library reloads on sign-in; reload once more so it includes this favorite.
        return refreshLibrary();
      })
      .catch((error) => failNotice(error instanceof Error ? error.message : t("favorites.failed")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, onAccountPage, favoriteAfterSignIn]);

  // Leaving the account pages also forgets where sign-in would have returned to.
  useEffect(() => {
    if (onAccountPage) return;
    setAddAfterSignIn(false);
    setSignInReturn(null);
  }, [onAccountPage]);

  useEffect(() => {
    if (accountCode) sessionStorage.setItem(ACCOUNT_CODE_KEY, JSON.stringify(accountCode));
    else sessionStorage.removeItem(ACCOUNT_CODE_KEY);
  }, [accountCode]);

  // An account page that isn't for this person right now (a cold link, or the session ended).
  const accountDetour = !nav.outside && isAccountPage(route.name) ? accountRedirect(route.name, Boolean(token), accountCode?.kind ?? null) : null;
  useEffect(() => {
    if (!accountDetour) return;
    if (accountDetour === TAB_ROOTS.you) nav.leaveAccount();
    else nav.openInHomeTab(accountDetour);
  }, [accountDetour, nav.leaveAccount, nav.openInHomeTab]);

  async function toggleFavorite(recipe: Recipe) {
    if (!user) {
      setFavoriteAfterSignIn(recipe);
      openAccountPage("signIn");
      failNotice(t("favorites.signIn"));
      return;
    }
    await setFavorite(recipe.id, !recipeIsFavorite(recipe));
  }

  function showFavorite(recipeId: string, favorite: boolean) {
    patchRecipe(recipeId, { isFavorite: favorite });
    setFavorites((current) =>
      favorite ? (current.includes(recipeId) ? current : [...current, recipeId]) : current.filter((id) => id !== recipeId),
    );
  }

  /** Sends one favorite change: "sent", "queue" (no connection or the server is down) or an error message. */
  async function sendFavorite(recipeId: string, favorite: boolean): Promise<"sent" | "queue" | string> {
    if (!navigator.onLine) return "queue";
    try {
      const response = favorite
        ? await apiFetch("/api/favorites", { method: "POST", body: JSON.stringify({ recipeId }) })
        : await apiFetch(`/api/favorites/${recipeId}`, { method: "DELETE" });
      if (response.ok) return "sent";
      if (shouldQueue({ status: response.status })) return "queue";
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      return serverText(data.error) ?? t("favorites.failed");
    } catch {
      return "queue";
    }
  }

  /**
   * Favorite or unfavorite a recipe (Library, Recipe detail, Discover). Shown at once; without a
   * connection the change is kept on this device and sent once the app is back online (DESIGN.md 5.4).
   * Returns false only when the server refused it.
   */
  async function setFavorite(recipeId: string, favorite: boolean): Promise<boolean> {
    if (!user) return false;
    const userId = user.id;
    showFavorite(recipeId, favorite);
    const result = await sendFavorite(recipeId, favorite);
    if (result === "sent") {
      setPendingState((current) => withoutChange(current, recipeId));
      return true;
    }
    if (result === "queue") {
      setPendingState((current) => withChange(current, userId, recipeId, favorite));
      setNotice(t("favorites.queued"));
      return true;
    }
    showFavorite(recipeId, !favorite);
    failNotice(result);
    return false;
  }

  async function rateRecipe(recipe: Recipe, rating: number) {
    if (!user) {
      openAccountPage("signIn");
      failNotice(t("rating.signIn"));
      return;
    }
    try {
      const response = await apiFetch(`/api/recipes/${recipe.id}/rating`, {
        method: "PUT",
        body: JSON.stringify({ rating }),
      });
      if (!response.ok) throw new Error(t("rating.failed"));
      const data = (await response.json()) as { ratingAvg: number; ratingCount: number; myRating: number };
      patchRecipe(recipe.id, { ratingAvg: data.ratingAvg, ratingCount: data.ratingCount, myRating: data.myRating });
    } catch (error) {
      failNotice(error instanceof Error ? error.message : t("rating.failed"));
    }
  }

  async function shareRecipe(recipe: Recipe) {
    void apiFetch("/api/events/share", {
      method: "POST",
      body: JSON.stringify({ recipeId: recipe.id }),
    }).catch(() => {
      // Share telemetry is best effort.
    });
    // The recipe's own link, wherever it was opened from (DESIGN.md 4.13).
    const shareData = {
      title: recipe.title,
      text: t("share.text", { title: recipe.title }),
      url: `${window.location.origin}/r/${recipe.id}`,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        setNotice(t("share.done"));
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        failNotice(t("share.failed"));
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${shareData.text} — ${shareData.url}`);
      setNotice(t("share.copied"));
    } catch {
      failNotice(t("share.unavailable"));
    }
  }

  async function deleteRecipe(id: string): Promise<string | null> {
    if (!user) {
      openAccountPage("signIn");
      return t("recipe.delete.signIn");
    }
    try {
      const response = await apiFetch(`/api/recipes/${id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(serverText(data.error) ?? t("recipe.delete.failedRetry"));
      }
      setRecipes((current) => current.filter((recipe) => recipe.id !== id));
      setFavorites((current) => current.filter((favoriteId) => favoriteId !== id));
      setHistory((current) => current.filter((entry) => entry.id !== id));
      if (detail?.id === id || (route.name === "public" && route.id === id)) nav.back();
      setNotice(t("recipe.delete.done"));
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : t("recipe.delete.failed");
      setNotice(message);
      return message;
    }
  }

  /** Owners and the admin save tags to the recipe; anyone else keeps them on this device. */
  async function addRecipeTag(recipe: Recipe, tag: string): Promise<string | null> {
    if (!recipe.canEdit) {
      setLocalTags((current) => ({ ...current, [recipe.id]: [...(current[recipe.id] ?? []), tag] }));
      return null;
    }
    try {
      const response = await apiFetch(`/api/recipes/${recipe.id}`, {
        method: "PATCH",
        body: JSON.stringify({ customTags: [...(recipe.customTags ?? []), tag] }),
      });
      const data = (await response.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
      if (!response.ok || !data.recipe) return serverText(data.error) ?? t("tags.failed");
      replaceRecipe(data.recipe);
      return null;
    } catch {
      return t("tags.failedConnection");
    }
  }

  function replaceRecipe(updated: Recipe) {
    setRecipes((current) => current.map((recipe) => (recipe.id === updated.id ? updated : recipe)));
    setDetail((current) => (current && current.id === updated.id ? updated : current));
  }

  async function saveIngredient(
    recipe: Recipe,
    index: number,
    changes: { amount?: number | null; unit?: string },
  ): Promise<string | null> {
    if (!user) {
      openAccountPage("signIn");
      return t("ingredient.signIn");
    }
    try {
      const response = await apiFetch(`/api/recipes/${recipe.id}/ingredients/${index}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      const data = (await response.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
      if (!response.ok || !data.recipe) return serverText(data.error) ?? t("ingredient.failed");
      replaceRecipe(data.recipe);
      setNotice(t("ingredient.updated"));
      return null;
    } catch {
      return t("ingredient.failedConnection");
    }
  }

  /** Takes a failed import off this person's own list (DESIGN.md 4.4). */
  async function dismissFailedJob(job: QueueJob) {
    try {
      const response = await apiFetch(`/api/recipes/import/dismiss/${job.id}`, { method: "POST" });
      // 404: the job is already gone (the queue history was cleared).
      if (!response.ok && response.status !== 404) throw new Error();
      setQueueJobs((current) => current.filter((item) => item.id !== job.id));
    } catch {
      failNotice(t("queue.failed.dismissFailed"));
    }
  }

  async function retryFailedJob(jobId: string, url?: string) {
    if (!user) {
      openAccountPage("signIn");
      failNotice(t("queue.signInToRetry"));
      return;
    }
    try {
      if (url) {
        // Re-submitting registers the signed-in user as a watcher first.
        const check = await apiFetch("/api/recipes/import", {
          method: "POST",
          body: JSON.stringify({ url }),
        });
        const checkData = (await check.json().catch(() => ({}))) as { recipe?: Recipe };
        if (check.ok && checkData.recipe) {
          setFailureDialog(null);
          registerImportedRecipe(checkData.recipe, t("add.linkAlreadySavedFavorite"), {
            openDetail: true,
            switchTab: true,
          });
          return;
        }
      }
      const response = await apiFetch(`/api/recipes/import/retry/${jobId}`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as {
        job?: ImportJob;
        error?: string;
        requiresVerification?: boolean;
        email?: string;
      };
      if (accountNeededToAdd(response, data)) {
        setFailureDialog(null);
        return;
      }
      if (!response.ok || !data.job) throw new Error(serverText(data.error) ?? t("queue.retryFailed"));
      setFailureDialog(null);
      setInstagramLink("");
      setRecipeText("");
      setNotice(t("queue.retryQueued"));
      openAddTab();
      void pollJobStatus(data.job.id);
    } catch (error) {
      failNotice(error instanceof Error ? error.message : t("queue.retryFailed"));
    }
  }

  function openManualSheet(job: QueueJob) {
    if (!user) {
      openAccountPage("signIn");
      failNotice(t("add.manual.signIn"));
      return;
    }
    setNotice("");
    // Add › New recipe is pushed from Add (DESIGN.md 4.6).
    nav.transition("push", () =>
      setManualSheet({
        jobId: job.id,
        url: job.url ?? "",
        thumbnailUrl: job.thumbnailUrl ?? null,
        initial: manualFormInitial(),
      }),
    );
  }

  /** Closes Recipe › Edit or Add › New recipe; `animate` slides it away like any pushed screen. */
  function closeEditor({ animate = true }: { animate?: boolean } = {}) {
    const close = () => {
      setEditScreen(null);
      setManualSheet(null);
    };
    if (animate) nav.transition("pop", close);
    else {
      nav.mark("pop");
      close();
    }
  }

  /** Runs `then` once the open edit screen is left (asking first about unsaved changes); at once otherwise. */
  function afterLeavingEditor(then: () => void) {
    if (!editorOpen || !editLeave.current) {
      then();
      return;
    }
    editLeave.current(() => {
      closeEditor({ animate: false });
      then();
    });
  }

  async function saveManualRecipe(payload: RecipeEditSave): Promise<string | null> {
    if (!manualSheet) return null;
    if (!user) {
      openAccountPage("signIn");
      return t("recipe.save.signIn");
    }
    try {
      const response = await apiFetch("/api/recipes/manual", {
        method: "POST",
        body: JSON.stringify({
          jobId: manualSheet.jobId,
          recipe: {
            title: payload.title,
            description: payload.description,
            category: payload.category,
            cuisine: payload.cuisine,
            mealTypes: [],
            dietTags: [],
            customTags: [],
            prepTimeMinutes: payload.prepTimeMinutes,
            basePortions: payload.basePortions,
            ingredients: payload.ingredients,
            instructions: payload.steps,
            totals: null,
          },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        recipe?: Recipe;
        error?: string;
        requiresVerification?: boolean;
        email?: string;
      };
      if (accountNeededToAdd(response, data)) return serverText(data.error) ?? t("recipe.save.signIn");
      if (!response.ok || !data.recipe) return serverText(data.error) ?? t("recipe.save.failed");
      const recipe = data.recipe;
      closeEditor({ animate: false });
      knownRecipes.current.set(recipe.id, recipe);
      setRecipes((current) => [recipe, ...current.filter((item) => item.id !== recipe.id)]);
      setFavorites((current) => (current.includes(recipe.id) ? current : [...current, recipe.id]));
      setHistory((current) =>
        current.some((entry) => entry.id === recipe.id)
          ? current
          : [{ ...recipe, action: "added", createdAt: new Date().toISOString() }, ...current],
      );
      openRecipe(recipe);
      setNotice(t("recipe.save.added"));
      void refreshQueue();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : t("recipe.save.failed");
    }
  }

  /**
   * You › Language (DESIGN.md 2.9): applies at once and stays on this device; signed in, it is saved
   * on the account too, so every device follows it.
   */
  async function changeLanguage(value: LanguageSetting) {
    setLanguageSetting(value);
    if (!token) return;
    try {
      await apiFetch("/api/auth/profile", { method: "PATCH", body: JSON.stringify({ language: value }) });
    } catch {
      // Kept on this device; the account catches up the next time it changes.
    }
  }

  /** Signed in, the account's language wins; an account without one takes this device's choice. */
  function syncLanguage(account: User) {
    if (account.language) setLanguageSetting(account.language);
    else if (languageSetting()) void changeLanguage(languageSetting());
  }

  function openEditSheet(recipe: Recipe) {
    if (!user) {
      openAccountPage("signIn");
      failNotice(t("recipe.edit.signIn"));
      return;
    }
    setNotice("");
    // Recipe › Edit is pushed from Recipe (DESIGN.md 4.6).
    nav.transition("push", () => setEditScreen({ recipe, initial: editFormInitial(recipe) }));
  }

  async function downscaleImage(file: File): Promise<Blob> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    return blob ?? file;
  }

  async function saveEditRecipe(payload: RecipeEditSave, image: RecipeImageChange): Promise<string | null> {
    if (!editSheet) return null;
    try {
      const response = await apiFetch(`/api/recipes/${editSheet.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: payload.title,
          description: payload.description,
          category: payload.category,
          cuisine: payload.cuisine,
          prepTimeMinutes: payload.prepTimeMinutes,
          basePortions: payload.basePortions,
          // Only when changed: saving them drops the recipe's translations (DESIGN.md 2.9).
          ...(payload.stepsChanged ? { steps: payload.steps } : {}),
          ...(payload.ingredientsChanged
            ? {
                ingredients: payload.ingredients.map((item) => ({
                  amount: item.amount,
                  unit: item.unit,
                  name: item.name,
                  from: item.from,
                  ...(item.nutrition.calories != null ? { nutrition: { calories: item.nutrition.calories } } : {}),
                })),
              }
            : {}),
          allergenTags: payload.allergenTags,
          stepJobs: payload.stepJobs,
          sourceUrls: payload.sourceUrls,
          ...(image.removed ? { imageUrl: null } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
      if (!response.ok || !data.recipe) return serverText(data.error) ?? t("recipe.edit.failed");
      let recipe = data.recipe;

      if (image.file) {
        const blob = await downscaleImage(image.file);
        const imageResponse = await apiFetch(`/api/recipes/${editSheet.id}/image`, {
          method: "POST",
          headers: { "Content-Type": blob.type },
          body: blob,
        });
        const imageData = (await imageResponse.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
        if (!imageResponse.ok || !imageData.recipe) return serverText(imageData.error) ?? t("recipe.edit.photoFailed");
        recipe = imageData.recipe;
      }

      knownRecipes.current.set(recipe.id, recipe);
      setRecipes((current) => current.map((item) => (item.id === recipe.id ? recipe : item)));
      setHistory((current) =>
        current.map((entry) => (entry.id === recipe.id ? { ...recipe, action: entry.action, createdAt: entry.createdAt } : entry)),
      );
      setDetail(recipe);
      closeEditor();
      setNotice(t("recipe.edit.updated"));
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : t("recipe.edit.failed");
    }
  }

  function switchAddMode(mode: AddMode) {
    setAddMode(mode);
    setAddError("");
  }


  function cancelFailedRetry() {
    setFailureDialog(null);
    setInstagramLink("");
    setRecipeText("");
    setNotice(t("add.cancelled"));
  }

  async function handleTextSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      sendToYouToAdd();
      return;
    }
    const text = recipeText.trim();
    if (!text) {
      setAddError(t("add.text.empty"));
      return;
    }
    setAddError("");
    setIsSubmittingText(true);
    try {
      const response = await apiFetch("/api/recipes/import/text", {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        alreadyFailed?: boolean;
        job?: ImportJob;
        recipe?: Recipe;
        duplicate?: boolean;
        message?: string;
        error?: string;
        requiresVerification?: boolean;
        email?: string;
      };
      if (accountNeededToAdd(response, result)) return;
      if (result.alreadyFailed && result.job) {
        setNotice("");
        setFailureDialog({
          jobId: result.job.id,
          url: undefined,
          title: t("queue.textTried.title"),
          message:
            [serverText(result.message) ?? t("queue.textTried.before"), failureReason(result.job.errorMessage)].filter(Boolean).join(" "),
        });
        return;
      }
      if (result.recipe) {
        registerImportedRecipe(
          result.recipe,
          result.duplicate
            ? t("add.textAlreadySaved")
            : t("add.textSaved"),
          { openDetail: true, switchTab: true },
        );
        return;
      }
      if (result.job) {
        // New job (202): clear the field and keep the sheet open; it shows under YOUR RECIPE.
        // Already queued (200): you became a watcher; scroll to that job (DESIGN.md 4.5).
        setRecipeText("");
        if (response.status === 202) setNotice(t("add.queued"));
        else {
          setNotice(t("add.alreadyQueued"));
          setScrollToJob(result.job.id);
        }
        void refreshQueue();
        void pollJobStatus(result.job.id);
        return;
      }
      throw new Error(serverText(result.error) ?? t("common.unexpectedResponse"));
    } catch (error) {
      setAddError(error instanceof Error ? error.message : t("add.queueFailed"));
    } finally {
      setIsSubmittingText(false);
    }
  }

  function registerImportedRecipe(
    recipe: Recipe,
    message: string,
    { openDetail = false, switchTab = false }: { openDetail?: boolean; switchTab?: boolean } = {},
  ) {
    knownRecipes.current.set(recipe.id, recipe);
    setRecipes((current) => [recipe, ...current.filter((item) => item.id !== recipe.id)]);
    if (user || recipe.isFavorite) {
      setFavorites((current) => (current.includes(recipe.id) ? current : [...current, recipe.id]));
    }
    if (user) {
      setHistory((current) =>
        current.some((entry) => entry.id === recipe.id)
          ? current
          : [{ ...recipe, action: "added", createdAt: new Date().toISOString() }, ...current],
      );
    }
    if (switchTab) {
      if (route.name !== "library") navigate(TAB_ROOTS.library);
    }
    if (openDetail) openRecipe(recipe);
    setInstagramLink("");
    setNotice(message);
    void refreshQueue();
  }

  useEffect(() => {
    if (!sharedLinkPending.current || !user || route.name !== "add") return;
    sharedLinkPending.current = false;
    if (instagramLink) void importLink(instagramLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, route.name]);

  async function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await importLink(instagramLink);
  }

  /** Tells the admin by email about a link the app turned down (server/rejected-links.js). */
  function reportRejectedLink(link: string) {
    if (!link.trim()) return;
    void apiFetch("/api/events/link-rejected", {
      method: "POST",
      body: JSON.stringify({ link: link.trim().slice(0, 4096) }),
    }).catch(() => {
      // Best effort: the person already sees why the link wasn't accepted.
    });
  }

  async function importLink(link: string) {
    const checked = checkImportLink(link);
    if ("error" in checked) {
      setAddError(checked.error);
      reportRejectedLink(link);
      return;
    }
    const url = new URL(checked.url);
    setAddError("");
    setIsSubmitting(true);
    try {
      const response = await apiFetch("/api/recipes/import", {
        method: "POST",
        body: JSON.stringify({ url: url.href }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          requiresVerification?: boolean;
          email?: string;
        };
        if (accountNeededToAdd(response, data)) return;
        throw new Error(serverText(data.error) ?? t("add.importFailed"));
      }
      const result = (await response.json()) as {
        alreadyFailed?: boolean;
        job?: ImportJob;
        recipe?: Recipe;
        duplicate?: boolean;
        reason?: string;
        message?: string;
      };
      if (result.alreadyFailed && result.job) {
        setNotice("");
        setFailureDialog({
          jobId: result.job.id,
          url: url.href,
          message:
            [serverText(result.message) ?? t("queue.linkTried.before"), failureReason(result.job.errorMessage)].filter(Boolean).join(" "),
        });
        return;
      }
      if (result.recipe) {
        registerImportedRecipe(
          result.recipe,
          result.reason === "source"
            ? user
              ? t("add.linkAlreadySavedFavorite")
              : t("add.linkAlreadySaved")
            : result.duplicate
              ? t("add.sameRecipe")
              : t("add.linkSaved"),
          { openDetail: true, switchTab: true },
        );
        return;
      }
      if (result.job) {
        // New job (202): clear the field and keep the sheet open; it shows under YOUR RECIPE.
        // Already queued (200): you became a watcher; scroll to that job (DESIGN.md 4.5).
        setInstagramLink("");
        if (response.status === 202) setNotice(t("add.queued"));
        else {
          setNotice(t("add.alreadyQueued"));
          setScrollToJob(result.job.id);
        }
        void refreshQueue();
        void pollJobStatus(result.job.id);
        return;
      }
      throw new Error(t("common.unexpectedResponse"));
    } catch (error) {
      setAddError(error instanceof Error ? error.message : "Recipe import failed. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function pollJobStatus(jobId: string) {
    try {
      const response = await apiFetch(`/api/recipes/import/status/${jobId}`);
      if (!response.ok) throw new Error(t("queue.statusFailed"));
      const result = (await response.json()) as { job: ImportJob };
      const job = result.job;
      if (job.status === "completed") {
        if (!job.recipeId) failNotice(t("queue.finishedNotLoaded"));
        void refreshQueue();
        return;
      }
      if (job.status === "failed") {
        failNotice(t("queue.extractFailed", { reason: serverText(job.errorMessage ?? job.error) ?? t("queue.unknownError") }));
        void refreshQueue();
        return;
      }
      window.setTimeout(() => void pollJobStatus(jobId), 2000);
    } catch {
      failNotice(t("queue.lostConnection"));
    }
  }

  async function postAuth(path: string, body: Record<string, unknown>) {
    const response = await apiFetch(path, { method: "POST", body: JSON.stringify(body) });
    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      /** The text box the error is about. */
      field?: string;
      token?: string;
      user?: User;
      requiresVerification?: boolean;
      email?: string;
      message?: string;
    };
    return { response, data };
  }

  /** Signed in: back to Add with the kept link (4.5), to the page sign-in started from, or to You. */
  function afterSignedIn() {
    if (addAfterSignIn) nav.leaveAccount(TAB_ROOTS.add);
    else if (signInReturn) nav.leaveAccount(signInReturn.outside ?? TAB_ROOTS[signInReturn.tab], signInReturn.tab);
    else nav.leaveAccount();
  }

  async function signIn(email: string, password: string): Promise<AccountError | null> {
    try {
      const { response, data } = await postAuth("/api/auth/login", { email, password });
      if (!response.ok) {
        if (data.requiresVerification && data.email) {
          setAccountCode({ kind: "verify", email: data.email });
          openAccountPage("confirmEmail");
          return null;
        }
        return { message: serverText(data.error) ?? t("account.wrongPassword") };
      }
      if (!data.token || !data.user) return { message: t("account.signInFailed") };
      setToken(data.token);
      setUser(data.user);
      setNotice(t("account.welcomeBack"));
      afterSignedIn();
      return null;
    } catch {
      return { message: t("common.offline") };
    }
  }

  async function register(email: string, password: string, displayName: string): Promise<AccountError | null> {
    try {
      const { response, data } = await postAuth("/api/auth/register", { email, password, displayName });
      if (!response.ok) return { message: serverText(data.error) ?? t("account.createFailed"), field: data.field };
      setAccountCode({ kind: "verify", email });
      openAccountPage("confirmEmail");
      return null;
    } catch {
      return { message: t("common.offline") };
    }
  }

  /** You › Confirm email: a new account's address, or the new address from Profile (DESIGN.md 4.7.1). */
  async function confirmEmail(code: string): Promise<AccountError | null> {
    if (!accountCode) return { message: t("account.badCode") };
    try {
      const changing = accountCode.kind === "change";
      const { response, data } = await postAuth(
        changing ? "/api/auth/confirm-email-change" : "/api/auth/verify-email",
        changing ? { code } : { email: accountCode.email, code },
      );
      if (!response.ok) return { message: serverText(data.error) ?? t("account.badCode") };
      setAccountCode(null);
      if (changing) {
        if (data.token) setToken(data.token);
        const updated = data.user;
        if (updated) setUser((current) => (current ? { ...current, ...updated } : updated));
        setNotice(t("account.emailChanged"));
        openAccountPage("profile");
      } else if (token) {
        // Signed in on an account that wasn't confirmed yet: carry on with what needed it.
        setNotice(t("account.emailConfirmed"));
        afterSignedIn();
      } else {
        setNotice(t("account.verified"));
        openAccountPage("signIn");
      }
      return null;
    } catch {
      return { message: t("common.offline") };
    }
  }

  async function sendResetCode(email: string): Promise<AccountError | null> {
    try {
      const { response, data } = await postAuth("/api/auth/forgot-password", { email });
      if (!response.ok) return { message: serverText(data.error) ?? t("account.sendFailed") };
      setAccountCode({ kind: "reset", email });
      openAccountPage("newPassword");
      return null;
    } catch {
      return { message: t("common.offline") };
    }
  }

  async function resetPassword(code: string, newPassword: string): Promise<AccountError | null> {
    if (!accountCode) return { message: t("account.badCode") };
    try {
      const { response, data } = await postAuth("/api/auth/reset-password", { email: accountCode.email, code, newPassword });
      if (!response.ok) return { message: serverText(data.error) ?? t("account.badCode"), field: data.field };
      setAccountCode(null);
      setNotice(t("account.passwordChanged"));
      openAccountPage("signIn");
      return null;
    } catch {
      return { message: t("common.offline") };
    }
  }

  async function resendCode(): Promise<AccountError | null> {
    if (!accountCode) return { message: t("account.resendFailed") };
    const paths = { verify: "resend-verification", change: "resend-email-change", reset: "resend-password-reset" };
    try {
      const { response, data } = await postAuth(`/api/auth/${paths[accountCode.kind]}`, { email: accountCode.email });
      return response.ok ? null : { message: serverText(data.error) ?? t("account.resendFailed") };
    } catch {
      return { message: t("common.offline") };
    }
  }

  /** You › Profile (DESIGN.md 4.7.1). A new email waits for its code; the old one stays in use until then. */
  async function saveProfile(changes: ProfileChanges): Promise<AccountError | null> {
    try {
      const response = await apiFetch("/api/auth/profile", { method: "PATCH", body: JSON.stringify(changes) });
      const data = (await response.json().catch(() => ({}))) as { user?: User; pendingEmail?: string; error?: string; field?: string };
      if (!response.ok || !data.user) return { message: serverText(data.error) ?? t("account.profileFailed"), field: data.field };
      const updated = data.user;
      setUser((current) => (current ? { ...current, ...updated } : updated));
      if (data.pendingEmail) {
        setAccountCode({ kind: "change", email: data.pendingEmail });
        openAccountPage("confirmEmail");
      } else {
        setNotice(t("account.profileUpdated"));
        nav.leaveAccount();
      }
      return null;
    } catch {
      return { message: t("common.offline") };
    }
  }

  /** Signing out or deleting the account removes this account's offline copies from the device (DESIGN.md 5.4). */
  function clearOfflineRecipes() {
    setPendingState({ userId: null, items: {} });
    if (typeof window !== "undefined" && "caches" in window) {
      for (const name of ["recipetor-recipes", "recipetor-media"]) void caches.delete(name).catch(() => undefined);
    }
  }

  function handleLogout() {
    clearOfflineRecipes();
    setAccountCode(null);
    // This device stops getting the signed-out account's notifications.
    void turnOffPush(token);
    setToken(null);
    setUser(null);
    setRecipes((current) => current.map((recipe) => ({ ...recipe, isFavorite: false, myRating: null, canDelete: false })));
    setFavorites([]);
    setHistory([]);
    setNotice(t("account.signedOut"));
  }

  async function deleteAccount(password: string): Promise<string | null> {
    if (!token) return t("account.signInFirst");
    try {
      const response = await apiFetch("/api/auth/delete-account", {
        method: "DELETE",
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        return serverText(data.error) ?? t("account.deleteFailed");
      }
      setToken(null);
      setUser(null);
      setRecipes([]);
      setFavorites([]);
      setHistory([]);
      setDeletingAccount(false);
      clearOfflineRecipes();
      void turnOffPush(null);
      setNotice(t("account.deleted"));
      return null;
    } catch {
      return t("common.offline");
    }
  }

  const detailBase = detail ? recipeBaseServings(detail) : 1;
  const detailServings = servings ?? detailBase;
  const chipFiltersSet =
    favoritesOnly || mealFilters.length + cuisineFilters.length + dietFilters.length + allergenFilters.length > 0;
  const filterActive = Boolean(query.trim()) || chipFiltersSet;
  function clearLibraryFilters() {
    setFavoritesOnly(false);
    setMealFilters([]);
    setCuisineFilters([]);
    setDietFilters([]);
    setAllergenFilters([]);
  }

  // Navigation shell (DESIGN.md 3.1, 5.2, 5.3).
  const librarySub = route.name === "library" && detail ? `detail:${detail.id}${showPosts ? ":posts" : ""}` : "";
  // Flat screens (Classes › Join, DESIGN.md 4.10) sit on the tab's stack but keep the tab bar.
  const flat = !nav.outside && isFlatPage(nav.path);
  const pushed = Boolean(nav.outside) || (nav.depth > 1 && !flat) || Boolean(librarySub) || editorShown;
  // The tab bar hides on pushed screens, in sheets and in full-screen modes (DESIGN.md 3.1).
  const sheetOpen = deletingAccount;
  // Wide layout (DESIGN.md 4.20): a sidebar instead of the tab bar, the tab's root in a list column,
  // and the pushed screen in a detail pane.
  const wide = useWideLayout();
  // Recipes show in the reader's language when translated (DESIGN.md 2.9).
  const reader = useReaderLanguage();
  const updateReady = useUpdateReady();
  const showTabBar = !wide && !pushed && !sheetOpen;
  /** Opens a page from a root screen: in the wide layout it replaces the detail pane's page. */
  const openFromList = (to: string) => afterLeavingEditor(() => (wide ? nav.openFromRoot(to) : navigate(to)));
  const editorKey = editScreen ? `edit:${editScreen.recipe.id}` : manualSheet ? `new:${manualSheet.jobId}` : "";
  const screenKey = nav.outside ? `outside:${nav.path}:${editorKey}` : `${nav.tab}:${nav.depth}:${nav.path}:${librarySub}:${editorKey}`;
  useScrollMemory(screenKey, nav.lastKind);
  const screenRef = useRef<HTMLDivElement>(null);
  useEdgeSwipeBack(
    !wide && pushed && !deletingAccount && !visibilityRecipe,
    () => nav.back({ animate: false }),
    screenRef,
  );
  const heroOnTop = !wide && !editorShown && route.name === "library" && !showPosts && Boolean(detail?.imageUrl);
  const discoverMounted = useRef(false);
  if (route.name === "discover") discoverMounted.current = true;

  // Renders the screen for a route other than Library's root and recipe detail (which live in App state).
  // The parameter shadows the current route so the wide layout can render a tab root and a pushed page.
  const renderRoute = (route: Route): ReactNode =>
    route.name === "classes" ? (
      <ClassesScreen
        token={token}
        selectedId={wide && nav.route.name === "class" ? nav.route.id : undefined}
        onOpenClass={(id) => openFromList(`/classes/${id}`)}
        onJoin={(code) => navigate(`/join/${code}`)}
        onOpenJoinForm={() => openFromList("/classes/join")}
        onOpenCreateForm={() => openFromList("/classes/new")}
        onNeedAuth={() => openAccountPage("signIn")}
      />
    ) : route.name === "classJoin" ? (
      <JoinClassScreen
        token={token}
        onBack={() => nav.back()}
        onNeedAuth={() => openAccountPage("signIn")}
        // Joined: the class takes the form's place. Waiting for approval: back to the list, where it shows.
        onJoined={(id) => (id ? nav.openFromRoot(`/classes/${id}`) : nav.back())}
      />
    ) : route.name === "classNew" ? (
      <CreateClassScreen
        token={token}
        onBack={() => nav.back()}
        onNeedAuth={() => openAccountPage("signIn")}
        onCreated={(id) => nav.openFromRoot(`/classes/${id}`)}
      />
    ) : route.name === "class" ? (
      <ClassDetailScreen
        classId={route.id}
        token={token}
        onBack={() => nav.back()}
        onOpenRecipe={(id) => void openRecipeById(id)}
        onOpenLibrary={() => navigate("/")}
      />
    ) : route.name === "join" ? (
      <JoinScreen
        code={route.code}
        token={token}
        onNeedAuth={() => openAccountPage("signIn")}
        onCreateAccount={() => openAccountPage("createAccount")}
        onOpenClass={(id) => navigate(`/classes/${id}`)}
        onBack={() => nav.back()}
      />
    ) : route.name === "discover" ? (
      // Discover stays mounted (below) so its search and results survive tab switches.
      <></>
    ) : route.name === "public" ? (
      <PublicRecipeScreen
        recipeId={route.id}
        token={token}
        known={recipes.find((recipe) => recipe.id === route.id)}
        renderRecipe={recipeDetailFor}
        // Like any recipe: from Discover back goes to Discover; opened from a link, "‹ Library".
        onBack={() => nav.back()}
      />
    ) : route.name === "add" ? (
      // Add (DESIGN.md 4.5): a root screen like the other tabs, with the queue below (4.4).
      !user ? (
        // Signed out (a shared link or /add opened directly): adding needs a verified account.
        <div className="add-screen ui-root">
          <LargeTitleHeader title={t("tab.add")} />
          <EmptyStateV2
            icon="lock"
            title={t("add.gate.title")}
            message={instagramLink ? t("add.gate.linkKept") : t("add.gate.message")}
            actions={
              <>
                <Button block onClick={() => askToSignInForAdd("signIn")}>
                  {t("account.signIn")}
                </Button>
                <Button kind="tinted" block onClick={() => askToSignInForAdd("createAccount")}>
                  {t("account.createAccount")}
                </Button>
              </>
            }
          />
        </div>
      ) : (
      <div className="add-screen ui-root">
        <LargeTitleHeader title={t("tab.add")} />
        <PullToRefresh onRefresh={refreshQueue} />
        <div className="add-sheet-mode">
          <Segmented
            label={t("add.mode.label")}
            value={addMode}
            onChange={switchAddMode}
            options={[
              { value: "link", label: t("add.mode.link") },
              { value: "text", label: t("add.mode.text") },
            ]}
          />
        </div>

        {addMode === "link" ? (
          <form onSubmit={handleImport} noValidate>
            {/* A text box with the search-field look (DESIGN.md 3.5, 4.5). */}
            <div className="add-link">
                <FieldBox
                  icon="link"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  label={t("add.link.label")}
                  error={Boolean(addError)}
                  placeholder={t("add.link.placeholder")}
                  value={instagramLink}
                  onChange={(value) => {
                    setInstagramLink(value);
                    setAddError("");
                  }}
                />
              <p className={`ui-section-footer${addError ? " is-error" : ""}`}>
                {addError || t("add.link.footer")}
              </p>
            </div>
            <div className="add-sheet-action">
              <Button type="submit" block busy={isSubmitting} disabled={isOffline}>
                {t("add.link.submit")}
              </Button>
            </div>
            <div className="add-share-tip">
              <Section>
                <Row icon="share" title={t("share.setup.title")} chevron onClick={() => navigate("/share-setup")} />
              </Section>
            </div>
          </form>
        ) : (
          <form onSubmit={handleTextSubmit} noValidate className="add-text">
            <Section
              footer={
                addError ||
                (recipeText.length > RECIPE_TEXT_MAX_CHARS * 0.8
                  ? t("add.text.footerCount", { count: recipeText.length, max: RECIPE_TEXT_MAX_CHARS })
                  : t("add.text.footer"))
              }
              error={Boolean(addError)}
            >
              <MultilineRow
                label={t("add.text.label")}
                value={recipeText}
                onChange={(value) => {
                  setRecipeText(value);
                  setAddError("");
                }}
                placeholder={t("add.text.placeholder")}
                minHeight={200}
                maxLength={RECIPE_TEXT_MAX_CHARS}
              />
            </Section>
            <div className="add-sheet-action">
              <Button type="submit" block busy={isSubmittingText} disabled={isOffline || recipeText.trim().length === 0}>
                {t("add.text.submit")}
              </Button>
            </div>
          </form>
        )}

        <p className="add-sheet-status" role="status">
          <span className={`add-sheet-dot is-${serverState}`} aria-hidden="true" />
          {isOffline
            ? t("add.status.offline")
            : serverState === "checking"
            ? t("add.status.checking")
            : serverState === "ready"
              ? t("add.status.ready")
              : serverState === "extractor-missing"
                ? t("add.status.extractorOffline")
                : t("add.status.serverDown")}
        </p>

        <QueueSections
          activeJobs={activeJobs}
          failedJobs={failedJobs}
          ownJob={ownJob}
          onEnterManually={openManualSheet}
          onDismiss={user ? dismissFailedJob : undefined}
          onRetryText={(job) =>
            setFailureDialog({
              jobId: job.id,
              title: t("queue.textTried.title"),
              message: [t("queue.textTried.message"), failureReason(job.errorMessage)].filter(Boolean).join(" "),
            })
          }
        />
      </div>
      )
    ) : route.name === "you" ? (
      <YouScreen
        selected={wide && nav.tab === "you" && nav.depth > 1 ? nav.route.name : undefined}
        user={user}
        unread={youBadge}
        onSignIn={() => openAccountPage("signIn")}
        onCreateAccount={() => openAccountPage("createAccount")}
        onOpenNotifications={() => openFromList("/notifications")}
        onOpenHistory={() => openFromList("/history")}
        onOpenPrivacy={() => openFromList("/privacy")}
        onOpenShareSetup={() => openFromList("/share-setup")}
        onSignOut={handleLogout}
        onOpenProfile={() => openFromList(ACCOUNT_PATHS.profile)}
        onLanguageChange={(value) => void changeLanguage(value)}
      />
    ) : route.name === "signIn" ? (
      <SignInScreen
        email={accountEmail}
        onEmail={setAccountEmail}
        onBack={() => nav.back()}
        onSubmit={signIn}
        onForgot={() => openAccountPage("forgotPassword")}
        onCreateAccount={() => openAccountPage("createAccount")}
      />
    ) : route.name === "createAccount" ? (
      <CreateAccountScreen
        email={accountEmail}
        onEmail={setAccountEmail}
        onBack={() => nav.back()}
        onSubmit={register}
        onSignIn={() => openAccountPage("signIn")}
      />
    ) : route.name === "forgotPassword" ? (
      <ForgotPasswordScreen
        email={accountEmail}
        onEmail={setAccountEmail}
        onBack={() => nav.back()}
        onSubmit={sendResetCode}
        onSignIn={() => openAccountPage("signIn")}
      />
    ) : route.name === "confirmEmail" || route.name === "newPassword" ? (
      <CodeScreen
        key={route.name}
        kind={route.name === "newPassword" ? "newPassword" : "confirm"}
        sentTo={accountCode?.email ?? ""}
        onBack={() => nav.back()}
        onSubmit={route.name === "newPassword" ? resetPassword : confirmEmail}
        onResend={resendCode}
        onSignIn={token ? null : () => openAccountPage("signIn")}
      />
    ) : route.name === "profile" ? (
      <ProfileScreen user={user} onBack={() => nav.back()} onSave={saveProfile} onDeleteAccount={() => setDeletingAccount(true)} />
    ) : route.name === "history" ? (
      <HistoryScreen
        entries={history}
        resolve={(entry) => recipes.find((item) => item.id === entry.id) ?? entry}
        isFavorite={recipeIsFavorite}
        onBack={() => nav.back()}
        onOpen={(recipe) => {
          // Recipes open in Library, like recipes opened from a class.
          navigate(TAB_ROOTS.library);
          nav.transition("push", () => openRecipe(recipe));
        }}
        onToggleFavorite={(recipe) => void toggleFavorite(recipe)}
      />
    ) : route.name === "notifications" ? (
      <NotificationsScreen
        token={token}
        onBack={() => nav.back()}
        onOpenClass={(id) => navigate(`/classes/${id}`)}
      />
    ) : route.name === "shareSetup" ? (
      <ShareSetupScreen onBack={() => nav.back()} />
    ) : route.name === "privacy" ? (
      <PrivacyScreen onBack={() => nav.back()} />
    ) : route.name === "notFound" ? (
      <div className="not-found ui-root">
        <EmptyStateV2
          icon="compass"
          title={t("notFound.title")}
          message={t("notFound.message")}
          actions={<Button onClick={() => navigate("/")}>{t("notFound.action")}</Button>}
        />
      </div>
    ) : null;

  /**
   * The one Recipe detail (DESIGN.md 4.2), with the same actions wherever the recipe was opened:
   * Library, History, a class, Discover or a shared link (4.9, 4.13). What shows depends only on the
   * recipe's permissions, never on the route.
   */
  function recipeDetailFor(recipe: Recipe, view: RecipeView) {
    return (
      <RecipeDetail
        key={recipe.id}
        recipe={recipe}
        favorite={recipeIsFavorite(recipe)}
        servings={view.servings}
        extraTags={localTags[recipe.id] ?? []}
        signedIn={Boolean(user)}
        onServingsChange={view.onServingsChange}
        onBack={view.onBack}
        onToggleFavorite={() => void toggleFavorite(recipe)}
        onShare={() => void shareRecipe(recipe)}
        onEdit={() => openEditSheet(recipe)}
        onVisibility={() => setVisibilityRecipe(recipe)}
        onOpenPosts={view.onOpenPosts}
        onRate={(rating) => void rateRecipe(recipe, rating)}
        onAddTag={(tag) => addRecipeTag(recipe, tag)}
        onSaveIngredient={(index, changes) => saveIngredient(recipe, index, changes)}
        onDelete={() => deleteRecipe(recipe.id)}
        onNeedAuth={() => openAccountPage("signIn")}
      />
    );
  }

  const detailView = detail && showPosts ? (
    <OriginalVideosScreen recipe={detail} onBack={() => nav.back()} />
  ) : detail ? (
    recipeDetailFor(detail, {
      servings: detailServings,
      onServingsChange: (value) => setServings(Math.max(1, value)),
      onBack: () => nav.back(),
      onOpenPosts: () => nav.transition("push", () => setShowPosts(true)),
    })
  ) : null;

  const libraryRoot = (
    <div className="screen library-root ui-root">
      <LargeTitleHeader title={t("tab.library")} />

      <PullToRefresh onRefresh={refreshLibrary} />
      <SearchField value={query} onChange={setQuery} placeholder={t("library.search")} label={t("library.search")} />

      <ChipRow>
        <ToggleChip label={t("library.favorites")} icon="heart" on={favoritesOnly} onChange={setFavoritesOnly} />
        <FilterChip label={t("library.filter.meal")} options={MEAL_OPTIONS} selected={mealFilters} onChange={setMealFilters} format={(meal) => mealLabel(meal, t.language)} />
        <FilterChip label={t("library.filter.cuisine")} options={cuisineOptions} selected={cuisineFilters} onChange={setCuisineFilters} format={(cuisine) => cuisineLabel(cuisine, t.language)} />
        <FilterChip label={t("library.filter.diet")} options={DIET_OPTIONS} selected={dietFilters} onChange={setDietFilters} format={(diet) => dietLabel(diet, t.language)} />
        <FilterChip
          label={t("library.filter.allergens")}
          options={ALLERGENS}
          selected={allergenFilters}
          onChange={setAllergenFilters}
          format={(allergen) => allergenFreeLabel(allergen, t.language)}
        />
        {chipFiltersSet && (
          <Button kind="text" onClick={clearLibraryFilters}>
            {t("library.clear")}
          </Button>
        )}
      </ChipRow>

      <QueueStatusCard
        activeJobs={activeJobs}
        extractorOffline={serverState === "extractor-missing"}
        onOpen={openAddTab}
      />

      {favoritesOnly && !user ? (
        <div className="library-gate">
          <EmptyStateV2
            icon="heart"
            title={t("library.favoritesGate.title")}
            message={t("library.favoritesGate.message")}
            actions={
              <>
                <Button block onClick={() => openAccountPage("signIn")}>{t("account.signIn")}</Button>
                <Button kind="tinted" block onClick={() => openAccountPage("createAccount")}>{t("account.createAccount")}</Button>
              </>
            }
          />
        </div>
      ) : (
        <>
          <div className="library-list">
            {!recipesLoaded ? (
              <div className="library-skeleton">
                <SkeletonRows count={6} />
              </div>
            ) : visibleRecipes.length > 0 ? (
              <Section
                header={t(favoritesOnly ? "library.countFavorites" : "library.countRecipes", { count: visibleRecipes.length })}
              >
                {visibleRecipes.map((recipe) => (
                  <RecipeRowV2
                    key={recipe.id}
                    selected={wide && detail?.id === recipe.id}
                    title={localizeRecipe(recipe, reader).recipe.title}
                    imageUrl={recipe.imageUrl}
                    meta={recipeSubtitle(recipe)}
                    rating={recipe.ratingAvg ?? null}
                    ratingCount={recipe.ratingCount ?? 0}
                    favorite={recipeIsFavorite(recipe)}
                    onOpen={() =>
                      // Wide: picking a row replaces the pane's page in place (DESIGN.md 4.20), after
                      // leaving an open Recipe › Edit (which asks first about unsaved changes).
                      wide ? afterLeavingEditor(() => openRecipe(recipe)) : nav.transition("push", () => openRecipe(recipe))
                    }
                    onToggleFavorite={() => void toggleFavorite(recipe)}
                  />
                ))}
              </Section>
            ) : filterActive ? (
              <EmptyStateV2
                icon="search"
                title={query.trim() ? t("library.noResultsFor", { query: query.trim() }) : t("library.noResults")}
                message={t("library.noResults.message")}
              />
            ) : favoritesOnly ? (
              <EmptyStateV2 icon="heart" title={t("library.noFavorites.title")} message={t("library.noFavorites.message")} />
            ) : (
              <EmptyStateV2
                icon="soup"
                title={t("library.empty.title")}
                message={t("library.empty.message")}
                actions={<Button onClick={openAddTab}>{t("library.empty.action")}</Button>}
              />
            )}
          </div>
        </>
      )}
    </div>
  );

  // Recipe › Edit and Add › New recipe: flat pushed screens above whatever opened them (DESIGN.md 4.6).
  const editorView = editScreen ? (
    <RecipeEditScreen
      key={`edit:${editScreen.recipe.id}`}
      mode="edit"
      initial={editScreen.initial}
      imageUrl={editScreen.recipe.imageUrl}
      linkAdders={linkAddersOf(editScreen.recipe)}
      allergenOptions={ALLERGENS}
      parentLabel={t("screen.recipe")}
      parentHref={nav.path}
      leaveRef={editLeave}
      hidden={!editorShown}
      onSave={saveEditRecipe}
      onLinkRejected={reportRejectedLink}
      onClose={() => closeEditor()}
    />
  ) : manualSheet ? (
    <RecipeEditScreen
      key={`new:${manualSheet.jobId}`}
      mode="manual"
      initial={manualSheet.initial}
      source={
        manualSheet.url
          ? { url: manualSheet.url, label: shortenUrl(manualSheet.url), thumbnailUrl: manualSheet.thumbnailUrl }
          : undefined
      }
      allergenOptions={ALLERGENS}
      parentLabel={t("tab.add")}
      parentHref={nav.path}
      leaveRef={editLeave}
      hidden={!editorShown}
      onSave={saveManualRecipe}
      onClose={() => closeEditor()}
    />
  ) : null;

  // Phone: one screen at a time.
  const content = editorShown ? null : (renderRoute(route) ?? detailView ?? libraryRoot);
  // Wide: the tab's root in the list column, the pushed page (or Library's recipe) in the detail pane.
  const listView = nav.tab === "library" ? libraryRoot : renderRoute(parseRoute(TAB_ROOTS[nav.tab]));
  const paneView = editorShown ? null : (nav.outside || nav.depth > 1 ? renderRoute(route) : nav.tab === "library" ? detailView : null);
  /** The pane's page was opened from the list, which stays visible: no back button. */
  const paneFirstLevel = !editorShown && !nav.outside && (nav.depth === 2 || (nav.depth === 1 && !showPosts));
  const discoverView = discoverMounted.current && (
    <div hidden={(wide ? nav.tab : route.name) !== "discover"}>
      <DiscoverScreen
        token={token}
        selectedId={wide && nav.route.name === "public" ? nav.route.id : undefined}
        onOpenRecipe={(id) => openFromList(`/r/${id}`)}
        onNeedAuth={() => openAccountPage("signIn")}
        onSetFavorite={setFavorite}
      />
    </div>
  );
  const tabItems = TAB_ITEMS.map((item) => ({
    ...item,
    label: t(`tab.${item.id}`),
    href: TAB_ROOTS[item.id],
    badge: item.id === "classes" ? classBadge : item.id === "you" ? youBadge : 0,
    ...(item.id === "add" ? { ariaLabel: t("tab.addAria"), capsule: true } : {}),
  }));
  function selectTab(id: string, event: { preventDefault: () => void }) {
    event.preventDefault();
    // From Recipe › Edit (the wide sidebar stays visible), leaving asks first about unsaved changes.
    afterLeavingEditor(() => {
      // Signed out, + goes to the You tab to sign in (DESIGN.md 4.5).
      if (id === "add" && !user && nav.tab !== "add") {
        sendToYouToAdd();
        return;
      }
      nav.selectTab(id as TabId);
    });
  }

  return (
    <div className={`app${isOffline ? " offline" : ""}${wide ? " is-wide" : ""}`}>
      {/* No top bars (DESIGN.md 3.2): content fades out under the status bar; on Recipe detail only past the hero. */}
      <StatusBarFade afterScroll={heroOnTop ? HERO_SCROLL : 0} />
      <BuildLabel commit={__COMMIT__} overHero={heroOnTop ? HERO_SCROLL : 0} />
      {isOffline && (
        <div className="ui-root">
          <ConnectionBanner />
        </div>
      )}
      {updateReady && !isOffline && !notice && (
        <div className="ui-root">
          <UpdateBanner onUpdate={applyUpdate} />
        </div>
      )}
      <BackLabelContext.Provider value={nav.backTitle}>
      {wide ? (
        <>
          <div className="wide-sidebar ui-root">
            <Sidebar current={nav.tab} onSelect={selectTab} tabs={tabItems} />
          </div>
          <div className="wide-list">
            {listView}
            {discoverView}
          </div>
          <main ref={screenRef} className="wide-pane">
            <HideBackContext.Provider value={paneFirstLevel}>
              {editorView}
              {paneView ?? (editorShown ? null : <WidePanePlaceholder tab={nav.tab} />)}
            </HideBackContext.Provider>
          </main>
        </>
      ) : (
        <div ref={screenRef} className="ui-stack-screen">
          {editorView}
          {content}
          {discoverView}
        </div>
      )}
      </BackLabelContext.Provider>
      {visibilityRecipe && (
        <VisibilitySheet
          recipeId={visibilityRecipe.id}
          visibility={visibilityRecipe.visibility ?? "private"}
          classIds={visibilityRecipe.classIds ?? []}
          token={token}
          onClose={() => setVisibilityRecipe(null)}
          onSaved={(visibility, classIds) => patchRecipe(visibilityRecipe.id, { visibility, classIds })}
        />
      )}
      {showTabBar && (
        <div className="ui-root">
          <TabBar current={nav.tab} onSelect={selectTab} tabs={tabItems} />
        </div>
      )}
      {deletingAccount && <DeleteAccountSheet onClose={() => setDeletingAccount(false)} onDelete={deleteAccount} />}

      {failureDialog && (
        <Alert
          title={failureDialog.title ?? t("queue.linkTried.title")}
          message={failureDialog.message}
          onDismiss={cancelFailedRetry}
          actions={[
            { label: t("common.cancel"), kind: "gray", onClick: cancelFailedRetry },
            user
              ? { label: t("common.tryAgain"), kind: "filled", onClick: () => void retryFailedJob(failureDialog.jobId, failureDialog.url) }
              : {
                  label: t("queue.signInToRetry.action"),
                  kind: "filled",
                  onClick: () => {
                    setFailureDialog(null);
                    openAccountPage("signIn");
                  },
                },
          ]}
        />
      )}


      {notice && (
        <div className="ui-root">
          <Toast
            icon={noticeError ? "alert-circle" : "check-circle"}
            onClose={() => setNotice("")}
            onClick={
              noticeRecipe
                ? () => {
                    const recipe = noticeRecipe;
                    setNotice("");
                    if (route.name !== "library") navigate(TAB_ROOTS.library);
                    nav.transition("push", () => openRecipe(recipe));
                  }
                : undefined
            }
          >
            {notice}
          </Toast>
        </div>
      )}
    </div>
  );
}

/** The detail pane before anything is picked in the list column (DESIGN.md 4.20). */
const PANE_ICONS: Record<TabId, "soup" | "compass" | "plus" | "users" | "circle-user"> = {
  library: "soup",
  discover: "compass",
  add: "plus",
  classes: "users",
  you: "circle-user",
};

function WidePanePlaceholder({ tab }: { tab: TabId }) {
  const t = useT();
  return (
    <div className="wide-pane-empty ui-root">
      <EmptyStateV2 icon={PANE_ICONS[tab]} title={t(`pane.${tab}.title`)} message={t(`pane.${tab}.message`)} />
    </div>
  );
}

export default App;



