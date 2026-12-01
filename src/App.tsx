import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import "./App.css";
import { TAB_ROOTS, useEdgeSwipeBack, useNavigation, useScrollMemory, useWebAppBottomChrome, readViewportInfo, type TabId } from "./lib/useRoute";
import { ALLERGENS, matchesRecipe } from "../shared/recipe-filter.js";
import { RecipeFormSheet, type RecipeImageChange } from "./features/RecipeFormSheet";
import { RecipeDetail } from "./features/RecipeDetail";
import { QueueScreen } from "./features/QueueScreen";
import { AccountSheet, type AccountView } from "./features/AccountSheet";
import { HistoryScreen } from "./features/HistoryScreen";
import {
  checkImportLink,
  emptyIngredient,
  sharedLinkFrom,
  type RecipeFormPayload,
  type RecipeFormValues,
} from "./lib/recipeForm";
import {
  Alert,
  Avatar,
  Button,
  isModalOpen,
  MultilineRow,
  ProgressBar,
  ConnectionBanner,
  ChipRow,
  EmptyState as EmptyStateV2,
  FilterChip,
  RecipeRow as RecipeRowV2,
  SearchField,
  Section,
  SkeletonRows,
  LargeTitleHeader,
  PullToRefresh,
  Toast,
  Segmented,
  Sheet,
  TabBar,
  ToolbarButton,
  ToolbarGroup,
} from "./ui";
import { ClassesScreen } from "./features/ClassesScreen";
import { ClassDetailScreen } from "./features/ClassDetail";
import { DiscoverScreen } from "./features/DiscoverScreen";
import { PublicRecipeScreen } from "./features/PublicRecipeScreen";
import { JoinScreen } from "./features/JoinScreen";
import { NotificationsScreen } from "./features/NotificationsScreen";
import { AdminReportsScreen } from "./features/AdminReportsScreen";
import { PrivacyScreen } from "./features/PrivacyScreen";
import { CookModeOverlay, VisibilitySheet } from "./features/RecipeTools";
import {
  pluralize,
  recipeBaseServings,
  recipeSubtitle,
  shortenUrl,
  type HistoryEntry,
  type Recipe,
} from "./lib/recipe";
import { type QueueJob } from "./lib/queue";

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

type User = { id: string; email: string; displayName?: string | null; isSiteAdmin?: boolean };
type LibraryShow = "all" | "favorites";
type DetailOrigin = "library" | "favorites" | "queue" | "history";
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
  window.history.replaceState(null, "", "/");
  return link;
})();

const MANUAL_FORM_INITIAL: RecipeFormValues = {
  title: "",
  category: "Dinner",
  cuisine: "",
  servings: null,
  prep: "",
  description: "",
  steps: "",
  ingredients: [emptyIngredient()],
  allergens: [],
  stepJobs: "",
  links: [],
};

function editFormInitial(recipe: Recipe): RecipeFormValues {
  return {
    title: recipe.title,
    category: recipe.category,
    cuisine: recipe.cuisine ?? "",
    servings: recipe.basePortions ?? null,
    prep: recipe.prepTimeMinutes != null ? String(recipe.prepTimeMinutes) : "",
    description: recipe.description ?? "",
    steps: (recipe.steps ?? []).join("\n"),
    ingredients: [],
    allergens: recipe.allergenTags ?? [],
    stepJobs: (recipe.stepJobs ?? []).join("\n"),
    links: recipe.sourceUrls ?? [],
  };
}

function importStageLabel(stage: string) {
  const labels: Record<string, string> = {
    queued: "Waiting in queue",
    fetching: "Fetching recipe",
    extracting: "Extracting recipe",
    saving: "Saving recipe",
    completed: "Recipe ready",
    failed: "Extraction failed",
  };
  return labels[stage] ?? "Working";
}

/** Library toolbar (DESIGN.md 4.1): Queue + Add share a capsule, then the Account avatar. */
function LibraryToolbar({
  queueCount,
  onQueue,
  onAdd,
  onAccount,
  accountName,
}: {
  queueCount: number;
  onQueue: () => void;
  onAdd: () => void;
  onAccount: () => void;
  accountName: string | null;
}) {
  return (
    <>
      <ToolbarGroup>
        <ToolbarButton bare icon="list-checks" label="Queue" badge={queueCount} onClick={onQueue} />
        <ToolbarButton bare icon="plus" label="Add recipe" onClick={onAdd} />
      </ToolbarGroup>
      <ToolbarButton label="Account" onClick={onAccount}>
        <Avatar name={accountName} />
      </ToolbarButton>
    </>
  );
}

const TAB_ITEMS: Array<{ id: TabId; label: string; icon: "book-open" | "compass" | "users" }> = [
  { id: "library", label: "Library", icon: "book-open" },
  { id: "discover", label: "Discover", icon: "compass" },
  { id: "classes", label: "Classes", icon: "users" },
];

function App() {
  const nav = useNavigation({
    libraryBack: () => {
      if (detail) closeDetail();
      else if (showQueue) setShowQueue(false);
      else if (showHistory) setShowHistory(false);
      else return false;
      return true;
    },
    librarySubOpen: () => Boolean(detail || showQueue || showHistory),
    libraryPopToRoot: () => {
      closeDetailSheets();
      setDetail(null);
      setShowQueue(false);
      setShowHistory(false);
    },
  });
  const { route, navigate } = nav;
  const [classBadge, setClassBadge] = useState(0);
  const [showVisibility, setShowVisibility] = useState(false);
  const [showCookMode, setShowCookMode] = useState(false);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("recipetor_token"));
  const [user, setUser] = useState<User | null>(null);
  /** The Account sheet's view, or null when it is closed (DESIGN.md 4.7). */
  const [authMode, setAuthMode] = useState<AccountView | null>(null);
  const [verifyEmail, setVerifyEmail] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [notice, setNotice] = useState("");
  /** A recipe the current toast opens when tapped ("Recipe ready: …"). */
  const [noticeRecipe, setNoticeRecipe] = useState<Recipe | null>(null);
  const [serverState, setServerState] = useState<ServerState>("checking");
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);

  const [query, setQuery] = useState("");
  const [mealFilters, setMealFilters] = useState<string[]>([]);
  const [cuisineFilters, setCuisineFilters] = useState<string[]>([]);
  const [dietFilters, setDietFilters] = useState<string[]>([]);
  const [allergenFilters, setAllergenFilters] = useState<string[]>([]);
  const [recipesLoaded, setRecipesLoaded] = useState(false);

  const [libraryShow, setLibraryShow] = useState<LibraryShow>("all");
  const [showAdd, setShowAdd] = useState(SHARED_LINK !== null);
  const [addError, setAddError] = useState("");
  const [detail, setDetail] = useState<Recipe | null>(null);
  const [detailOrigin, setDetailOrigin] = useState<DetailOrigin>("library");
  const [servings, setServings] = useState<number | null>(null);
  const [localTags, setLocalTags] = useState<Record<string, string[]>>({});

  const [showQueue, setShowQueue] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const [failureDialog, setFailureDialog] = useState<FailureDialogState | null>(null);
  const [manualSheet, setManualSheet] = useState<{
    jobId: string;
    url: string;
    thumbnailUrl: string | null;
  } | null>(null);

  const [instagramLink, setInstagramLink] = useState(SHARED_LINK ?? "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [importJob, setImportJob] = useState<ImportJob | null>(null);

  const [editSheet, setEditSheet] = useState<Recipe | null>(null);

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
        setDetailOrigin("library");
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
      return;
    }
    let cancelled = false;
    apiFetch("/api/classes")
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { classes?: Array<{ pendingApprovals?: number; status?: string }> };
        if (cancelled) return;
        let count = 0;
        for (const item of data.classes ?? []) {
          count += item.pendingApprovals ?? 0;
          if (item.status === "pending") count += 1;
        }
        setClassBadge(count);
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
  }, [token]);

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
    const timer = window.setTimeout(() => setNotice(""), 4200);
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
            if (active) setUser(data.user);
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
            setNotice("Saved recipes couldn't be loaded. Refresh to try again.");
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
          setNotice(`Recipe ready: ${known.title}`);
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
            setNotice(`Recipe ready: ${recipe.title}`);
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
      if (route.name === "library" && (detail || showQueue || showHistory)) nav.back();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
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
        (libraryShow !== "favorites" || favoriteSet.has(recipe.id) || Boolean(recipe.isFavorite)) &&
        matchesRecipe(recipe, filters),
    );
  }, [recipes, query, mealFilters, cuisineFilters, dietFilters, allergenFilters, libraryShow, favoriteSet]);

  function recipeIsFavorite(recipe: Recipe) {
    return favoriteSet.has(recipe.id) || Boolean(recipe.isFavorite);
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

  function openBacklog() {
    nav.mark("push");
    setShowAdd(false);
    setShowQueue(true);
    void refreshQueue();
  }

  function closeDetailSheets() {
    setShowVisibility(false);
    setShowCookMode(false);
  }

  function openRecipe(recipe: Recipe, origin: DetailOrigin) {
    nav.mark("push");
    setShowAdd(false);
    setDetail(recipe);
    setDetailOrigin(origin);
    setServings(recipeBaseServings(recipe));
    closeDetailSheets();
    if (origin === "queue") setShowQueue(false);
    if (origin === "history") setShowHistory(false);
    void apiFetch("/api/events/recipe-view", {
      method: "POST",
      body: JSON.stringify({ recipeId: recipe.id }),
    }).catch(() => {
      // Usage telemetry is best effort.
    });
  }

  function closeDetail() {
    const origin = detailOrigin;
    nav.mark("pop");
    setDetail(null);
    closeDetailSheets();
    if (origin === "queue") setShowQueue(true);
    if (origin === "history") setShowHistory(true);
  }

  async function toggleFavorite(recipe: Recipe) {
    if (!user) {
      setAuthMode("login");
      setNotice("Sign in to save favorites.");
      return;
    }
    const wasFavorite = recipeIsFavorite(recipe);
    const next = !wasFavorite;
    patchRecipe(recipe.id, { isFavorite: next });
    setFavorites((current) =>
      next ? (current.includes(recipe.id) ? current : [...current, recipe.id]) : current.filter((id) => id !== recipe.id),
    );
    try {
      const response = next
        ? await apiFetch("/api/favorites", { method: "POST", body: JSON.stringify({ recipeId: recipe.id }) })
        : await apiFetch(`/api/favorites/${recipe.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Couldn't update favorite.");
    } catch (error) {
      patchRecipe(recipe.id, { isFavorite: wasFavorite });
      setFavorites((current) =>
        wasFavorite
          ? current.includes(recipe.id)
            ? current
            : [...current, recipe.id]
          : current.filter((id) => id !== recipe.id),
      );
      setNotice(error instanceof Error ? error.message : "Couldn't update favorite.");
    }
  }

  async function rateRecipe(recipe: Recipe, rating: number) {
    if (!user) {
      setAuthMode("login");
      setNotice("Sign in to rate recipes.");
      return;
    }
    try {
      const response = await apiFetch(`/api/recipes/${recipe.id}/rating`, {
        method: "PUT",
        body: JSON.stringify({ rating }),
      });
      if (!response.ok) throw new Error("Couldn't save your rating.");
      const data = (await response.json()) as { ratingAvg: number; ratingCount: number; myRating: number };
      patchRecipe(recipe.id, { ratingAvg: data.ratingAvg, ratingCount: data.ratingCount, myRating: data.myRating });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Couldn't save your rating.");
    }
  }

  async function shareRecipe(recipe: Recipe) {
    void apiFetch("/api/events/share", {
      method: "POST",
      body: JSON.stringify({ recipeId: recipe.id }),
    }).catch(() => {
      // Share telemetry is best effort.
    });
    const shareData = { title: recipe.title, text: `Try this recipe: ${recipe.title}`, url: window.location.href };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        setNotice("Recipe shared.");
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setNotice("Couldn't share this recipe right now.");
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${shareData.text} — ${shareData.url}`);
      setNotice("Recipe link copied to clipboard.");
    } catch {
      setNotice("Sharing isn't available in this browser.");
    }
  }

  async function deleteRecipe(id: string): Promise<string | null> {
    if (!user) {
      setAuthMode("login");
      return "Sign in to delete recipes.";
    }
    try {
      const response = await apiFetch(`/api/recipes/${id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Couldn't delete the recipe. Try again.");
      }
      setRecipes((current) => current.filter((recipe) => recipe.id !== id));
      setFavorites((current) => current.filter((favoriteId) => favoriteId !== id));
      setHistory((current) => current.filter((entry) => entry.id !== id));
      if (detail?.id === id) nav.back();
      setNotice("Recipe deleted.");
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Couldn't delete the recipe.";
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
      if (!response.ok || !data.recipe) return data.error ?? "Couldn't save the tag.";
      replaceRecipe(data.recipe);
      return null;
    } catch {
      return "Couldn't save the tag. Check your connection.";
    }
  }

  async function reportRecipe(recipe: Recipe, reason: string, details: string): Promise<string | null> {
    try {
      const response = await apiFetch(`/api/public/recipes/${recipe.id}/report`, {
        method: "POST",
        body: JSON.stringify({ reason, details }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        return data.error ?? "Couldn't send that report.";
      }
      setNotice("Thanks. The site admin will review it.");
      return null;
    } catch {
      return "Couldn't send that report. Check your connection.";
    }
  }

  function replaceRecipe(updated: Recipe) {
    setRecipes((current) => current.map((recipe) => (recipe.id === updated.id ? updated : recipe)));
    setDetail((current) => (current && current.id === updated.id ? updated : current));
  }

  async function saveIngredient(index: number, changes: { amount?: number | null; unit?: string }): Promise<string | null> {
    if (!detail) return null;
    if (!user) {
      setAuthMode("login");
      return "Sign in to edit ingredients.";
    }
    try {
      const response = await apiFetch(`/api/recipes/${detail.id}/ingredients/${index}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      const data = (await response.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
      if (!response.ok || !data.recipe) return data.error ?? "Couldn't update the ingredient.";
      replaceRecipe(data.recipe);
      setNotice("Ingredient updated.");
      return null;
    } catch {
      return "Couldn't update the ingredient. Check your connection.";
    }
  }

  async function retryFailedJob(jobId: string, url?: string) {
    if (!user) {
      setAuthMode("login");
      setNotice("Sign in to try again.");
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
          registerImportedRecipe(checkData.recipe, "This link was already saved. Opened it and added it to your favorites.", {
            openDetail: true,
            switchTab: true,
          });
          return;
        }
      }
      const response = await apiFetch(`/api/recipes/import/retry/${jobId}`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { job?: ImportJob; error?: string };
      if (!response.ok || !data.job) throw new Error(data.error ?? "Couldn't retry this import.");
      setFailureDialog(null);
      setImportJob(data.job);
      setInstagramLink("");
      setRecipeText("");
      setNotice("Retry queued.");
      openBacklog();
      void pollJobStatus(data.job.id);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Couldn't retry this import.");
    }
  }

  function openManualSheet(job: QueueJob) {
    if (!user) {
      setAuthMode("login");
      setNotice("Sign in to add a recipe manually.");
      return;
    }
    setNotice("");
    setManualSheet({
      jobId: job.id,
      url: job.url ?? "",
      thumbnailUrl: job.thumbnailUrl ?? null,
    });
  }

  async function saveManualRecipe(payload: RecipeFormPayload): Promise<string | null> {
    if (!manualSheet) return null;
    if (!user) {
      setAuthMode("login");
      return "Sign in to save this recipe.";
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
      const data = (await response.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
      if (!response.ok || !data.recipe) return data.error ?? "Couldn't save the recipe.";
      const recipe = data.recipe;
      setManualSheet(null);
      knownRecipes.current.set(recipe.id, recipe);
      setRecipes((current) => [recipe, ...current.filter((item) => item.id !== recipe.id)]);
      setFavorites((current) => (current.includes(recipe.id) ? current : [...current, recipe.id]));
      setHistory((current) =>
        current.some((entry) => entry.id === recipe.id)
          ? current
          : [{ ...recipe, action: "added", createdAt: new Date().toISOString() }, ...current],
      );
      setShowQueue(false);
      openRecipe(recipe, "library");
      setNotice("Recipe added.");
      void refreshQueue();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Couldn't save the recipe.";
    }
  }

  function openEditSheet(recipe: Recipe) {
    if (!user) {
      setAuthMode("login");
      setNotice("Sign in to edit a recipe.");
      return;
    }
    setNotice("");
    setEditSheet(recipe);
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

  async function saveEditRecipe(payload: RecipeFormPayload, image: RecipeImageChange): Promise<string | null> {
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
          steps: payload.steps,
          allergenTags: payload.allergenTags,
          stepJobs: payload.stepJobs,
          sourceUrls: payload.sourceUrls,
          ...(image.removed ? { imageUrl: null } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
      if (!response.ok || !data.recipe) return data.error ?? "Couldn't update the recipe.";
      let recipe = data.recipe;

      if (image.file) {
        const blob = await downscaleImage(image.file);
        const imageResponse = await apiFetch(`/api/recipes/${editSheet.id}/image`, {
          method: "POST",
          headers: { "Content-Type": blob.type },
          body: blob,
        });
        const imageData = (await imageResponse.json().catch(() => ({}))) as { recipe?: Recipe; error?: string };
        if (!imageResponse.ok || !imageData.recipe) return imageData.error ?? "Saved, but the photo couldn't be uploaded.";
        recipe = imageData.recipe;
      }

      knownRecipes.current.set(recipe.id, recipe);
      setRecipes((current) => current.map((item) => (item.id === recipe.id ? recipe : item)));
      setHistory((current) =>
        current.map((entry) => (entry.id === recipe.id ? { ...recipe, action: entry.action, createdAt: entry.createdAt } : entry)),
      );
      setDetail(recipe);
      setEditSheet(null);
      setNotice("Recipe updated.");
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Couldn't update the recipe.";
    }
  }

  function switchAddMode(mode: AddMode) {
    setAddMode(mode);
    setAddError("");
  }

  const canPaste = typeof navigator !== "undefined" && typeof navigator.clipboard?.readText === "function";
  async function pasteLink() {
    try {
      const text = await navigator.clipboard.readText();
      const link = sharedLinkFrom(new URLSearchParams({ text })) || text.trim();
      setInstagramLink(link);
      setAddError("");
    } catch {
      setAddError("Couldn't read the clipboard. Long-press the field and choose Paste.");
    }
  }

  function cancelFailedRetry() {
    setFailureDialog(null);
    setInstagramLink("");
    setRecipeText("");
    setNotice("Request cancelled.");
  }

  async function handleTextSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      setAuthMode("login");
      return;
    }
    const text = recipeText.trim();
    if (!text) {
      setAddError("Paste a recipe first.");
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
      };
      if (result.alreadyFailed && result.job) {
        setNotice("");
        setFailureDialog({
          jobId: result.job.id,
          url: undefined,
          title: "Text already tried",
          message:
            result.message ??
            "This text was tried before but the AI could not turn it into a recipe.",
        });
        return;
      }
      if (result.recipe) {
        registerImportedRecipe(
          result.recipe,
          result.duplicate
            ? "This text was already saved. Opened it and added it to your favorites."
            : "Recipe normalized and saved to your recipe box.",
          { openDetail: true, switchTab: true },
        );
        return;
      }
      if (result.job) {
        setImportJob(result.job);
        setRecipeText("");
        setNotice("Added to the queue.");
        openBacklog();
        void pollJobStatus(result.job.id);
        return;
      }
      throw new Error(result.error ?? "Unexpected server response.");
    } catch (error) {
      setAddError(error instanceof Error ? error.message : "Couldn't queue that recipe. Try again.");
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
      setShowAdd(false);
      if (route.name !== "library") navigate(TAB_ROOTS.library);
    }
    if (openDetail) openRecipe(recipe, "library");
    setInstagramLink("");
    setNotice(message);
    void refreshQueue();
  }

  async function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = checkImportLink(instagramLink);
    if ("error" in checked) {
      setAddError(checked.error);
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
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Recipe import failed. Try again.");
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
            result.message ??
            "This link was tried before but it was not possible to extract the recipe.",
        });
        return;
      }
      if (result.recipe) {
        registerImportedRecipe(
          result.recipe,
          result.reason === "source"
            ? user
              ? "This link was already saved. Opened it and added it to your favorites."
              : "This link was already saved. Here's the recipe."
            : result.duplicate
              ? "Same recipe found. The new Instagram link was added to it."
              : "Recipe extracted and saved to your recipe box.",
          { openDetail: true, switchTab: true },
        );
        return;
      }
      if (result.job) {
        setImportJob(result.job);
        setInstagramLink("");
        setNotice("Added to the queue.");
        openBacklog();
        void pollJobStatus(result.job.id);
        return;
      }
      throw new Error("Unexpected server response.");
    } catch (error) {
      setAddError(error instanceof Error ? error.message : "Recipe import failed. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function pollJobStatus(jobId: string) {
    try {
      const response = await apiFetch(`/api/recipes/import/status/${jobId}`);
      if (!response.ok) throw new Error("Failed to check job status.");
      const result = (await response.json()) as { job: ImportJob };
      const job = result.job;
      setImportJob((current) => (current == null || current.id === job.id ? job : current));

      if (job.status === "completed") {
        if (!job.recipeId) setNotice("The recipe finished, but it couldn't be loaded.");
        setImportJob((current) => (current?.id === job.id ? null : current));
        void refreshQueue();
        return;
      }
      if (job.status === "failed") {
        setNotice(`Failed to extract recipe: ${job.errorMessage ?? job.error ?? "Unknown error during extraction."}`);
        setImportJob((current) => (current?.id === job.id ? null : current));
        return;
      }
      window.setTimeout(() => void pollJobStatus(jobId), 2000);
    } catch {
      setNotice("Lost connection to the import job. Please try again.");
      setImportJob((current) => (current?.id === jobId ? null : current));
    }
  }

  async function postAuth(path: string, body: Record<string, unknown>) {
    const response = await apiFetch(path, { method: "POST", body: JSON.stringify(body) });
    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      token?: string;
      user?: User;
      requiresVerification?: boolean;
      email?: string;
      message?: string;
    };
    return { response, data };
  }

  async function signIn(email: string, password: string, welcome = "Welcome back!"): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/login", { email, password });
      if (!response.ok) {
        if (data.requiresVerification && data.email) {
          setVerifyEmail(data.email);
          setAuthMode("verify");
          return null;
        }
        return data.error ?? "That email and password don’t match.";
      }
      if (!data.token || !data.user) return "Sign in failed. Try again.";
      setToken(data.token);
      setUser(data.user);
      setAuthMode(null);
      setNotice(welcome);
      return null;
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  async function register(email: string, password: string, displayName: string): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/register", { email, password, displayName });
      if (response.ok && data.token && data.user) {
        setToken(data.token);
        setUser(data.user);
        setAuthMode(null);
        setNotice("Account created. Welcome to Recipetor!");
        return null;
      }
      if (data.requiresVerification || response.ok) {
        setVerifyEmail(data.email ?? email);
        setAuthMode("verify");
        return null;
      }
      return data.error ?? "Couldn’t create the account.";
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  async function verifyCode(code: string): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/verify-email", { email: verifyEmail, code });
      if (!response.ok) return data.error ?? "That code didn’t work.";
      setAuthMode("login");
      setNotice("Email verified. You can sign in now.");
      return null;
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  async function resendVerification(): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/resend-verification", { email: verifyEmail });
      return response.ok ? null : (data.error ?? "Couldn’t send a new code.");
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  async function sendResetCode(email: string): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/forgot-password", { email });
      if (!response.ok) return data.error ?? "Couldn’t send the code.";
      setResetEmail(email);
      setAuthMode("reset-password");
      return null;
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  async function resetPassword(code: string, newPassword: string): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/reset-password", { email: resetEmail, code, newPassword });
      if (!response.ok) return data.error ?? "That code didn’t work.";
      setAuthMode("login");
      setNotice("Password changed. Sign in with the new one.");
      return null;
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  async function resendResetCode(): Promise<string | null> {
    try {
      const { response, data } = await postAuth("/api/auth/resend-password-reset", { email: resetEmail });
      return response.ok ? null : (data.error ?? "Couldn’t send a new code.");
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  function clearOfflineRecipes() {
    if (typeof window !== "undefined" && "caches" in window) void caches.delete("recipetor-recipes").catch(() => undefined);
  }

  function handleLogout() {
    clearOfflineRecipes();
    setToken(null);
    setUser(null);
    setRecipes((current) => current.map((recipe) => ({ ...recipe, isFavorite: false, myRating: null, canDelete: false })));
    setFavorites([]);
    setHistory([]);
    setNotice("Signed out.");
  }

  async function deleteAccount(password: string): Promise<string | null> {
    if (!token) return "Sign in first.";
    try {
      const response = await apiFetch("/api/auth/delete-account", {
        method: "DELETE",
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        return data.error ?? "Couldn’t delete the account.";
      }
      setToken(null);
      setUser(null);
      setRecipes([]);
      setFavorites([]);
      setHistory([]);
      setAuthMode(null);
      clearOfflineRecipes();
      setNotice("Your account was deleted.");
      return null;
    } catch {
      return "Couldn’t reach the server. Check your connection.";
    }
  }

  const detailBase = detail ? recipeBaseServings(detail) : 1;
  const detailServings = servings ?? detailBase;
  const detailScale = detailBase > 0 ? detailServings / detailBase : 1;
  const detailFavorite = detail ? recipeIsFavorite(detail) : false;
  const chipFiltersSet =
    mealFilters.length + cuisineFilters.length + dietFilters.length + allergenFilters.length > 0;
  const filterActive = Boolean(query.trim()) || chipFiltersSet;
  function clearLibraryFilters() {
    setMealFilters([]);
    setCuisineFilters([]);
    setDietFilters([]);
    setAllergenFilters([]);
  }

  // Navigation shell (DESIGN.md 3.1, 5.2, 5.3).
  const librarySub = route.name === "library" ? (detail ? `detail:${detail.id}` : showQueue ? "queue" : showHistory ? "history" : "") : "";
  const pushed = Boolean(nav.outside) || nav.depth > 1 || Boolean(librarySub);
  const showTabBar = !pushed && !showCookMode;
  const webAppChrome = useWebAppBottomChrome();
  const libraryToolbar = (
    <LibraryToolbar
      queueCount={activeJobs.length}
      onQueue={() => nav.transition("push", openBacklog)}
      onAdd={() => setShowAdd(true)}
      onAccount={() => setAuthMode("home")}
      accountName={user ? user.displayName || user.email : null}
    />
  );
  const screenKey = nav.outside ? `outside:${nav.path}` : `${nav.tab}:${nav.depth}:${nav.path}:${librarySub}`;
  useScrollMemory(screenKey, nav.lastKind);
  const screenRef = useRef<HTMLDivElement>(null);
  useEdgeSwipeBack(
    pushed && !authMode && !showAdd && !showCookMode && !showVisibility,
    () => nav.back({ animate: false }),
    screenRef,
  );
  const discoverMounted = useRef(false);
  if (route.name === "discover") discoverMounted.current = true;

  const featureView =
    route.name === "classes" ? (
      <ClassesScreen
        token={token}
        onOpenClass={(id) => navigate(`/classes/${id}`)}
        onJoin={(code) => navigate(`/join/${code}`)}
        onOpenNotifications={() => navigate("/notifications")}
        onNeedAuth={() => setAuthMode("login")}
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
        onNeedAuth={() => setAuthMode("login")}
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
        onBack={() => nav.back()}
        onNeedAuth={() => setAuthMode("login")}
        onOpenPrivacy={() => navigate("/privacy")}
        onNotice={setNotice}
      />
    ) : route.name === "notifications" ? (
      <NotificationsScreen
        token={token}
        onBack={() => nav.back()}
        onOpenClass={(id) => navigate(`/classes/${id}`)}
      />
    ) : route.name === "adminReports" ? (
      <AdminReportsScreen
        token={token}
        onBack={() => nav.back()}
        onOpenRecipe={(id) => navigate(`/r/${id}`)}
      />
    ) : route.name === "privacy" ? (
      <PrivacyScreen onBack={() => nav.back()} />
    ) : route.name === "notFound" ? (
      <div className="not-found ui-root">
        <EmptyStateV2
          icon="compass"
          title="Page not found"
          message="This link doesn't go anywhere."
          actions={<Button onClick={() => navigate("/")}>Go to Library</Button>}
        />
      </div>
    ) : null;

  const content = featureView ? featureView : detail ? (
    <RecipeDetail
      key={detail.id}
      recipe={detail}
      favorite={detailFavorite}
      servings={detailServings}
      extraTags={localTags[detail.id] ?? []}
      signedIn={Boolean(user)}
      onServingsChange={(value) => setServings(Math.max(1, value))}
      onBack={() => nav.back()}
      onToggleFavorite={() => void toggleFavorite(detail)}
      onShare={() => void shareRecipe(detail)}
      onEdit={() => openEditSheet(detail)}
      onVisibility={() => setShowVisibility(true)}
      onCook={() => setShowCookMode(true)}
      onRate={(rating) => void rateRecipe(detail, rating)}
      onAddTag={(tag) => addRecipeTag(detail, tag)}
      onSaveIngredient={saveIngredient}
      onDelete={() => deleteRecipe(detail.id)}
      onReport={(reason, details) => reportRecipe(detail, reason, details)}
      onNeedAuth={() => setAuthMode("login")}
    />
  ) : showQueue ? (
    <QueueScreen
      activeJobs={activeJobs}
      failedJobs={failedJobs}
      ownJob={ownJob}
      onBack={() => nav.back()}
      onRefresh={refreshQueue}
      onEnterManually={openManualSheet}
      onRetryText={(job) =>
        setFailureDialog({
          jobId: job.id,
          title: "Text already tried",
          message: job.errorMessage ?? "The AI could not turn this text into a recipe.",
        })
      }
    />
  ) : showHistory ? (
    <HistoryScreen
      entries={history}
      resolve={(entry) => recipes.find((item) => item.id === entry.id) ?? entry}
      isFavorite={recipeIsFavorite}
      onBack={() => nav.back()}
      onOpen={(recipe) => nav.transition("push", () => openRecipe(recipe, "history"))}
      onToggleFavorite={(recipe) => void toggleFavorite(recipe)}
    />
  ) : (
    <div className="screen library-root ui-root">
      <LargeTitleHeader title="Recipetor" trailing={webAppChrome !== "none" ? undefined : libraryToolbar} />
      {/* iOS web-app mode: the toolbar joins the row of Safari's floating back / share buttons. */}
      {webAppChrome !== "none" && <div className={`library-bottom-tools is-${webAppChrome}`}>{libraryToolbar}</div>}
      {/* Temporary: viewport numbers on iPhone, to tune the bottom toolbar placement. */}
      {/iPhone/.test(navigator.userAgent) && (
        <p className="library-viewport-diag">
          {readViewportInfo().summary}, placement {webAppChrome}
        </p>
      )}

      <PullToRefresh onRefresh={refreshLibrary} />
      <SearchField value={query} onChange={setQuery} placeholder="Search recipes or ingredients" label="Search recipes or ingredients" />

      <div className="library-show">
        <Segmented
          label="Show"
          value={libraryShow}
          onChange={setLibraryShow}
          options={[
            { value: "all", label: "All" },
            { value: "favorites", label: "Favorites" },
          ]}
        />
      </div>

      {libraryShow === "favorites" && !user ? (
        <div className="library-gate">
          <EmptyStateV2
            icon="heart"
            title="Sign in to see your favorites"
            message="Your favorites and history sync across devices."
            actions={
              <>
                <Button block onClick={() => setAuthMode("login")}>Sign in</Button>
                <Button kind="tinted" block onClick={() => setAuthMode("register")}>Create account</Button>
              </>
            }
          />
        </div>
      ) : (
        <>
          <ChipRow>
            <FilterChip label="Meal" options={MEAL_OPTIONS} selected={mealFilters} onChange={setMealFilters} />
            <FilterChip label="Cuisine" options={cuisineOptions} selected={cuisineFilters} onChange={setCuisineFilters} />
            <FilterChip label="Diet" options={DIET_OPTIONS} selected={dietFilters} onChange={setDietFilters} />
            <FilterChip
              label="Allergens"
              options={ALLERGENS}
              selected={allergenFilters}
              onChange={setAllergenFilters}
              format={(allergen) => `No ${allergen.toLowerCase()}`}
            />
            {chipFiltersSet && (
              <Button kind="text" onClick={clearLibraryFilters}>
                Clear
              </Button>
            )}
          </ChipRow>

          <div className="library-list">
            {!recipesLoaded ? (
              <div className="library-skeleton">
                <SkeletonRows count={6} />
              </div>
            ) : visibleRecipes.length > 0 ? (
              <Section header={`${visibleRecipes.length} ${pluralize(visibleRecipes.length, "recipe")}`}>
                {visibleRecipes.map((recipe) => (
                  <RecipeRowV2
                    key={recipe.id}
                    title={recipe.title}
                    imageUrl={recipe.imageUrl}
                    meta={recipeSubtitle(recipe)}
                    rating={recipe.ratingAvg ?? null}
                    ratingCount={recipe.ratingCount ?? 0}
                    favorite={recipeIsFavorite(recipe)}
                    onOpen={() =>
                      nav.transition("push", () => openRecipe(recipe, libraryShow === "favorites" ? "favorites" : "library"))
                    }
                    onToggleFavorite={() => void toggleFavorite(recipe)}
                  />
                ))}
              </Section>
            ) : filterActive ? (
              <EmptyStateV2
                icon="search"
                title={query.trim() ? `No results for “${query.trim()}”` : "No results"}
                message="Try another word or clear the filters."
              />
            ) : libraryShow === "favorites" ? (
              <EmptyStateV2 icon="heart" title="No favorites yet" message="Tap the heart on a recipe to keep it here." />
            ) : (
              <EmptyStateV2
                icon="soup"
                title="No recipes yet"
                message="Tap + to add one from an Instagram link."
                actions={<Button onClick={() => setShowAdd(true)}>Add recipe</Button>}
              />
            )}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className={`app${isOffline ? " offline" : ""}`}>
      {isOffline && (
        <div className="ui-root">
          <ConnectionBanner />
        </div>
      )}
      <div ref={screenRef} className="ui-stack-screen">
        {content}
        {discoverMounted.current && (
          <div hidden={route.name !== "discover"}>
            <DiscoverScreen
              token={token}
              onOpenRecipe={(id) => navigate(`/r/${id}`)}
              onNeedAuth={() => setAuthMode("login")}
            />
          </div>
        )}
      </div>
      {showVisibility && detail && (
        <VisibilitySheet
          recipeId={detail.id}
          visibility={detail.visibility ?? "private"}
          classIds={detail.classIds ?? []}
          token={token}
          onClose={() => setShowVisibility(false)}
          onSaved={(visibility, classIds) =>
            setDetail((current) => (current ? { ...current, visibility, classIds } : current))
          }
        />
      )}
      {showCookMode && detail && (
        <CookModeOverlay
          title={detail.title}
          ingredients={detail.ingredients ?? []}
          steps={detail.steps ?? []}
          stepJobs={detail.stepJobs ?? []}
          scale={detailScale}
          servings={detailServings}
          onClose={() => setShowCookMode(false)}
        />
      )}
      {showTabBar && (
        <div className="ui-root">
          <TabBar
            current={nav.tab}
            onSelect={(id, event) => {
              event.preventDefault();
              nav.selectTab(id as TabId);
            }}
            tabs={TAB_ITEMS.map((item) => ({
              ...item,
              href: TAB_ROOTS[item.id],
              badge: item.id === "classes" ? classBadge : 0,
            }))}
          />
        </div>
      )}
      {showAdd && (
        <Sheet title="Add Recipe" detent="large" grouped onClose={() => setShowAdd(false)}>
          <div className="add-sheet">
            <div className="add-sheet-mode">
              <Segmented
                label="How to add a recipe"
                value={addMode}
                onChange={switchAddMode}
                options={[
                  { value: "link", label: "From link" },
                  { value: "text", label: "Paste text" },
                ]}
              />
            </div>

            {addMode === "link" ? (
              <form onSubmit={handleImport} noValidate>
                <Section
                  footer={addError || "Public Instagram posts and reels. We’ll turn it into a recipe you can cook."}
                  error={Boolean(addError)}
                >
                  <li className="ui-row-item">
                    <div className={`ui-field-row add-link-row${addError ? " is-error" : ""}`}>
                      <input
                        type="url"
                        inputMode="url"
                        autoComplete="url"
                        enterKeyHint="go"
                        aria-label="Instagram link"
                        aria-invalid={Boolean(addError) || undefined}
                        placeholder="Paste an Instagram link"
                        value={instagramLink}
                        onChange={(event) => {
                          setInstagramLink(event.target.value);
                          setAddError("");
                        }}
                      />
                      {canPaste && (
                        <Button kind="gray" small onClick={() => void pasteLink()}>
                          Paste
                        </Button>
                      )}
                    </div>
                  </li>
                </Section>
                <div className="add-sheet-action">
                  <Button type="submit" block busy={isSubmitting} disabled={isOffline}>
                    Add to queue
                  </Button>
                </div>
              </form>
            ) : user ? (
              <form onSubmit={handleTextSubmit} noValidate>
                <Section
                  footer={
                    addError ||
                    `AI tidies it into ingredients and steps and won’t add anything you didn’t paste. ${recipeText.length.toLocaleString()} / ${RECIPE_TEXT_MAX_CHARS.toLocaleString()}`
                  }
                  error={Boolean(addError)}
                >
                  <MultilineRow
                    label="Recipe text"
                    value={recipeText}
                    onChange={(value) => {
                      setRecipeText(value);
                      setAddError("");
                    }}
                    placeholder="Paste the recipe text"
                    minHeight={200}
                    maxLength={RECIPE_TEXT_MAX_CHARS}
                  />
                </Section>
                <div className="add-sheet-action">
                  <Button type="submit" block busy={isSubmittingText} disabled={isOffline || recipeText.trim().length === 0}>
                    Create recipe
                  </Button>
                </div>
              </form>
            ) : (
              <EmptyStateV2
                icon="lock"
                title="Sign in to paste a recipe"
                message="Adding a recipe from pasted text needs an account."
                actions={
                  <>
                    <Button
                      block
                      onClick={() => {
                        setShowAdd(false);
                        setAuthMode("login");
                      }}
                    >
                      Sign in
                    </Button>
                    <Button
                      kind="tinted"
                      block
                      onClick={() => {
                        setShowAdd(false);
                        setAuthMode("register");
                      }}
                    >
                      Create account
                    </Button>
                  </>
                }
              />
            )}

            <p className="add-sheet-status" role="status">
              <span className={`add-sheet-dot is-${serverState}`} aria-hidden="true" />
              {isOffline
                ? "You’re offline. Adding a recipe needs a connection."
                : serverState === "checking"
                ? "Checking the recipe extractor…"
                : serverState === "ready"
                  ? "Recipe extractor connected"
                  : serverState === "extractor-missing"
                    ? "Extractor offline. Links wait in the queue until it’s back."
                    : "Recipe server unavailable. Try again in a moment."}
            </p>

            {importJob && (
              <Section footer="You can add another link while this one runs.">
                <li className="ui-row-item">
                  <div className="ui-row add-sheet-job" role="status" aria-live="polite">
                    <div className="add-sheet-job-line">
                      <span>{importJob.stageLabel || importStageLabel(importJob.stage)}</span>
                      <span>{Math.round(importJob.progress)}%</span>
                    </div>
                    <ProgressBar value={importJob.progress} label="Latest recipe" />
                  </div>
                </li>
              </Section>
            )}
          </div>
        </Sheet>
      )}
      {authMode && (
        <AccountSheet
          key={user ? "in" : "out"}
          user={user}
          view={authMode}
          verifyEmail={verifyEmail}
          resetEmail={resetEmail}
          onView={setAuthMode}
          onClose={() => setAuthMode(null)}
          onSignIn={(email, password) => signIn(email, password)}
          onRegister={register}
          onVerify={verifyCode}
          onResendVerification={resendVerification}
          onForgot={sendResetCode}
          onReset={resetPassword}
          onResendReset={resendResetCode}
          onOpenHistory={() =>
            nav.transition("push", () => {
              setAuthMode(null);
              if (route.name !== "library") navigate(TAB_ROOTS.library);
              setDetail(null);
              setShowQueue(false);
              setShowHistory(true);
            })
          }
          onOpenNotifications={() => {
            setAuthMode(null);
            navigate("/notifications");
          }}
          onOpenPrivacy={() => {
            setAuthMode(null);
            navigate("/privacy");
          }}
          onOpenAdminReports={() => {
            setAuthMode(null);
            navigate("/admin/reports");
          }}
          onSignOut={() => {
            setAuthMode(null);
            handleLogout();
          }}
          onDeleteAccount={deleteAccount}
        />
      )}

      {failureDialog && (
        <Alert
          title={failureDialog.title ?? "Link already tried"}
          message={failureDialog.message}
          onDismiss={cancelFailedRetry}
          actions={[
            { label: "Cancel", kind: "gray", onClick: cancelFailedRetry },
            user
              ? { label: "Try again", kind: "filled", onClick: () => void retryFailedJob(failureDialog.jobId, failureDialog.url) }
              : {
                  label: "Sign in to try again",
                  kind: "filled",
                  onClick: () => {
                    setFailureDialog(null);
                    setShowAdd(false);
                    setAuthMode("login");
                  },
                },
          ]}
        />
      )}

      {editSheet && (
        <RecipeFormSheet
          mode="edit"
          initial={editFormInitial(editSheet)}
          imageUrl={editSheet.imageUrl}
          allergenOptions={ALLERGENS}
          onSave={saveEditRecipe}
          onClose={() => setEditSheet(null)}
        />
      )}

      {manualSheet && (
        <RecipeFormSheet
          mode="manual"
          initial={MANUAL_FORM_INITIAL}
          source={
            manualSheet.url
              ? { url: manualSheet.url, label: shortenUrl(manualSheet.url), thumbnailUrl: manualSheet.thumbnailUrl }
              : undefined
          }
          allergenOptions={ALLERGENS}
          onSave={saveManualRecipe}
          onClose={() => setManualSheet(null)}
        />
      )}

      {notice && (
        <div className="ui-root">
          <Toast
            icon={/^(couldn|failed|lost|sign in|enter|that|the recipe finished)/i.test(notice) ? "alert-circle" : "check-circle"}
            onClose={() => {
              setNotice("");
              setNoticeRecipe(null);
            }}
            onClick={
              noticeRecipe && notice.startsWith("Recipe ready")
                ? () => {
                    const recipe = noticeRecipe;
                    setNotice("");
                    setNoticeRecipe(null);
                    if (route.name !== "library") navigate(TAB_ROOTS.library);
                    nav.transition("push", () => openRecipe(recipe, showQueue ? "queue" : "library"));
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

export default App;



