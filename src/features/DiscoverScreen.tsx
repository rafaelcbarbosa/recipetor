import { useEffect, useState } from "react";
import { apiFetch, type PublicRecipe } from "../lib/api";
import { localizeRecipe } from "../lib/language";
import { useT } from "../lib/i18n";
import { addedByName, recipeSubtitle } from "../lib/recipe";
import { Button, EmptyState, FavoriteButton, Icon, LargeTitleHeader, PullToRefresh, RecipeRow, SearchField, Section, SkeletonRows } from "../ui";

type PublicSummary = Pick<
  PublicRecipe,
  | "id"
  | "title"
  | "description"
  | "cuisine"
  | "mealTypes"
  | "dietTags"
  | "allergenTags"
  | "prepTimeMinutes"
  | "imageUrl"
  | "ratingAvg"
  | "ratingCount"
  | "sourceCredit"
  | "sharedBy"
  | "updatedAt"
  | "isFavorite"
>;

const meta = (recipe: PublicSummary) =>
  recipe.cuisine || recipe.mealTypes?.length || recipe.prepTimeMinutes ? recipeSubtitle({ ...recipe, category: "Other" }) : "";

/** The server sends "Shared by Ana" / "Shared by a Recipetor family". */
export function sharedByText(sharedBy: string | null | undefined, t: ReturnType<typeof useT>) {
  const name = sharedBy?.replace(/^Shared by /, "").trim();
  return t("discover.sharedBy", { name: name ? addedByName(name) : t("recipe.addedBy.family") });
}

/** Discover (DESIGN.md 4.9): public recipes from other families. Tapping one opens its read-only page. */
export function DiscoverScreen({
  token,
  onOpenRecipe,
  onNeedAuth,
  onFavoriteChange,
  selectedId,
}: {
  token: string | null;
  /** Wide layout: the recipe open in the detail pane. */
  selectedId?: string;
  onOpenRecipe: (id: string) => void;
  onBack?: () => void;
  onNeedAuth: () => void;
  /** Tells the Library, where a favorited recipe shows under Favorites (DESIGN.md 4.9). */
  onFavoriteChange?: (id: string, favorite: boolean) => void;
}) {
  const t = useT();
  const reader = t.language;
  const [query, setQuery] = useState("");
  const [recipes, setRecipes] = useState<PublicSummary[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  async function load(nextPage: number, append: boolean) {
    if (append) setLoadingMore(true);
    try {
      const data = await apiFetch<{ recipes: PublicSummary[]; hasMore: boolean; total: number }>(
        `/api/public/recipes?page=${nextPage}&q=${encodeURIComponent(query)}`,
        { token },
      );
      setRecipes((current) => (append && current ? [...current, ...data.recipes] : data.recipes));
      setHasMore(data.hasMore);
      setPage(nextPage);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("discover.loadFailed"));
      setRecipes((current) => current ?? []);
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(1, false), query ? 250 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, token]);

  /** The Favorite heart (DESIGN.md 4.9): favoriting someone else's recipe is how you keep it. */
  async function toggleFavorite(recipe: PublicSummary) {
    if (!token) {
      onNeedAuth();
      return;
    }
    const next = !recipe.isFavorite;
    setRecipes((current) => current?.map((item) => (item.id === recipe.id ? { ...item, isFavorite: next } : item)) ?? null);
    try {
      await apiFetch(`/api/public/recipes/${recipe.id}/favorite`, { method: next ? "POST" : "DELETE", token });
      onFavoriteChange?.(recipe.id, next);
    } catch (err) {
      setRecipes((current) => current?.map((item) => (item.id === recipe.id ? { ...item, isFavorite: !next } : item)) ?? null);
      setError(err instanceof Error ? err.message : t("favorites.failed"));
    }
  }

  const searching = query.trim().length > 0;
  const featured = !searching && recipes ? recipes.filter((recipe) => recipe.imageUrl).slice(0, 6) : [];

  return (
    <div className="discover ui-root">
      <LargeTitleHeader title={t("tab.discover")} />
      <PullToRefresh onRefresh={() => load(1, false)} />
      <SearchField value={query} onChange={setQuery} placeholder={t("discover.search")} label={t("discover.search")} />

      {!token && (
        <p className="discover-note">
          {t.parts("discover.signInNote", {
            signIn: (
              <button key="sign-in" type="button" className="ui-btn text ui-press" onClick={onNeedAuth}>
                <span>{t("account.signIn")}</span>
              </button>
            ),
          })}
        </p>
      )}
      {error && <p className="ui-section-footer is-error discover-error" role="alert">{error}</p>}

      {recipes === null ? (
        <div className="discover-loading">
          <SkeletonRows count={5} />
        </div>
      ) : recipes.length === 0 ? (
        <EmptyState
          icon="compass"
          title={searching ? t("library.noResultsFor", { query: query.trim() }) : t("history.empty.title")}
          message={searching ? t("discover.noResults.message") : t("discover.empty.message")}
        />
      ) : (
        <>
          {featured.length > 0 && (
            <section className="discover-featured" aria-labelledby="discover-featured-title">
              <h2 id="discover-featured-title" className="ui-section-header">
                {t("queue.card.others")}
              </h2>
              <div className="discover-carousel">
                {featured.map((recipe) => (
                  <div key={recipe.id} className="discover-card">
                    <button type="button" className="discover-card-open ui-press" onClick={() => onOpenRecipe(recipe.id)}>
                      <span className="discover-card-image">
                        {recipe.imageUrl ? <img src={recipe.imageUrl} alt="" loading="lazy" /> : <Icon name="soup" size={40} />}
                      </span>
                      <span className="discover-card-title">{localizeRecipe(recipe, reader).recipe.title}</span>
                      <span className="discover-card-credit">{sharedByText(recipe.sharedBy, t)}</span>
                    </button>
                    <FavoriteButton
                      className="discover-card-heart"
                      title={localizeRecipe(recipe, reader).recipe.title}
                      favorite={Boolean(recipe.isFavorite)}
                      onToggle={() => void toggleFavorite(recipe)}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          <Section header={searching ? t("discover.results") : t("discover.new")}>
            {recipes.map((recipe) => (
              <RecipeRow
                key={recipe.id}
                selected={recipe.id === selectedId}
                title={localizeRecipe(recipe, reader).recipe.title}
                imageUrl={recipe.imageUrl}
                meta={meta(recipe) || sharedByText(recipe.sharedBy, t)}
                rating={recipe.ratingAvg}
                ratingCount={recipe.ratingCount}
                favorite={Boolean(recipe.isFavorite)}
                onOpen={() => onOpenRecipe(recipe.id)}
                onToggleFavorite={() => void toggleFavorite(recipe)}
              />
            ))}
          </Section>

          {hasMore && (
            <div className="discover-more">
              <Button kind="gray" block busy={loadingMore} onClick={() => void load(page + 1, true)}>
                {t("discover.loadMore")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
