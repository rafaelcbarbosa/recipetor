import { useEffect, useState } from "react";
import { apiFetch, type PublicRecipe } from "../lib/api";
import { localizeRecipe, useReaderLanguage } from "../lib/language";
import { Button, EmptyState, Icon, LargeTitleHeader, PullToRefresh, RecipeRow, SearchField, Section, SkeletonRows } from "../ui";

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
  [recipe.cuisine, recipe.mealTypes?.[0], recipe.prepTimeMinutes ? `${recipe.prepTimeMinutes} min` : null].filter(Boolean).join(" · ");

/** Discover (DESIGN.md 4.9): public recipes from other families. Tapping one opens its read-only page. */
export function DiscoverScreen({
  token,
  onOpenRecipe,
  onNeedAuth,
  selectedId,
}: {
  token: string | null;
  /** Wide layout: the recipe open in the detail pane. */
  selectedId?: string;
  onOpenRecipe: (id: string) => void;
  onBack?: () => void;
  onNeedAuth: () => void;
}) {
  const reader = useReaderLanguage();
  const [query, setQuery] = useState("");
  const [recipes, setRecipes] = useState<PublicSummary[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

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
      setError(err instanceof Error ? err.message : "Couldn't load Discover.");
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

  async function toggleSave(recipe: PublicSummary) {
    if (!token) {
      onNeedAuth();
      return;
    }
    const next = !recipe.isFavorite;
    setSaving(recipe.id);
    setRecipes((current) => current?.map((item) => (item.id === recipe.id ? { ...item, isFavorite: next } : item)) ?? null);
    try {
      await apiFetch(`/api/public/recipes/${recipe.id}/favorite`, { method: next ? "POST" : "DELETE", token });
    } catch (err) {
      setRecipes((current) => current?.map((item) => (item.id === recipe.id ? { ...item, isFavorite: !next } : item)) ?? null);
      setError(err instanceof Error ? err.message : "Couldn't save that recipe.");
    } finally {
      setSaving(null);
    }
  }

  const searching = query.trim().length > 0;
  const featured = !searching && recipes ? recipes.filter((recipe) => recipe.imageUrl).slice(0, 6) : [];

  return (
    <div className="discover ui-root">
      <LargeTitleHeader title="Discover" />
      <PullToRefresh onRefresh={() => load(1, false)} />
      <SearchField value={query} onChange={setQuery} placeholder="Search shared recipes" label="Search shared recipes" />

      {!token && (
        <p className="discover-note">
          <button type="button" className="ui-btn text ui-press" onClick={onNeedAuth}>
            <span>Sign in</span>
          </button>{" "}
          to save recipes and report anything that looks wrong.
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
          title={searching ? `No results for “${query.trim()}”` : "Nothing here yet"}
          message={searching ? "Try another word." : "When families share a recipe publicly, it appears here."}
        />
      ) : (
        <>
          {featured.length > 0 && (
            <section className="discover-featured" aria-labelledby="discover-featured-title">
              <h2 id="discover-featured-title" className="ui-section-header">
                From other families
              </h2>
              <div className="discover-carousel">
                {featured.map((recipe) => (
                  <button key={recipe.id} type="button" className="discover-card ui-press" onClick={() => onOpenRecipe(recipe.id)}>
                    <span className="discover-card-image">
                      {recipe.imageUrl ? <img src={recipe.imageUrl} alt="" loading="lazy" /> : <Icon name="soup" size={40} />}
                    </span>
                    <span className="discover-card-title">{localizeRecipe(recipe, reader).recipe.title}</span>
                    <span className="discover-card-credit">{recipe.sharedBy || "Shared by a Recipetor family"}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <Section header={searching ? "Results" : "New"}>
            {recipes.map((recipe) => (
              <RecipeRow
                key={recipe.id}
                selected={recipe.id === selectedId}
                title={localizeRecipe(recipe, reader).recipe.title}
                imageUrl={recipe.imageUrl}
                meta={meta(recipe) || recipe.sharedBy}
                rating={recipe.ratingAvg}
                ratingCount={recipe.ratingCount}
                onOpen={() => onOpenRecipe(recipe.id)}
                trailing={
                  <Button kind={recipe.isFavorite ? "gray" : "tinted"} small busy={saving === recipe.id} onClick={() => void toggleSave(recipe)}>
                    {recipe.isFavorite ? "Saved" : "Save"}
                  </Button>
                }
              />
            ))}
          </Section>

          {hasMore && (
            <div className="discover-more">
              <Button kind="gray" block busy={loadingMore} onClick={() => void load(page + 1, true)}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
