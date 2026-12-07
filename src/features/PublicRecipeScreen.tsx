import { useEffect, useState, type ReactNode } from "react";
import { apiFetch, type PublicRecipe } from "../lib/api";
import { recipeBaseServings, type Nutrition, type Recipe } from "../lib/recipe";
import { Button, EmptyState, PushedNavBar, SkeletonRows } from "../ui";
import { OriginalVideosScreen } from "./OriginalVideosScreen";
import { useT } from "../lib/i18n";

/** A public recipe fetched on its own (a shared link opened before the Library has loaded). */
function asRecipe(recipe: PublicRecipe): Recipe {
  return {
    id: recipe.id,
    title: recipe.title,
    description: recipe.description,
    category: recipe.category,
    cuisine: recipe.cuisine,
    mealTypes: recipe.mealTypes,
    dietTags: recipe.dietTags,
    allergenTags: recipe.allergenTags,
    prepTimeMinutes: recipe.prepTimeMinutes,
    baseServings: recipe.baseServings,
    imageUrl: recipe.imageUrl,
    ingredients: recipe.ingredients.map((item) => ({ ...item, nutrition: (item.nutrition as Nutrition | null | undefined) ?? null })),
    steps: recipe.steps,
    nutritionPerPortion: (recipe.nutritionPerPortion as Nutrition | null) ?? null,
    ratingAvg: recipe.ratingAvg,
    ratingCount: recipe.ratingCount,
    sourceUrls: recipe.sources?.length ? recipe.sources.map((source) => source.url) : recipe.sourceUrl ? [recipe.sourceUrl] : [],
    sourceAddedAt: recipe.sources?.map((source) => source.addedAt),
    sourceAddedBy: recipe.sources?.map((source) => source.addedBy),
    addedByNames: recipe.addedByNames,
    addedBy: recipe.addedBy ?? null,
    visibility: "public",
    canEdit: false,
    canDelete: false,
    isFavorite: recipe.isFavorite,
    originalLang: recipe.originalLang ?? null,
    translations: recipe.translations,
  };
}

/** What the recipe screen needs from this route; App renders the one Recipe detail (DESIGN.md 4.2). */
export type RecipeView = {
  servings: number;
  onServingsChange: (servings: number) => void;
  onBack?: () => void;
  onOpenPosts: () => void;
  footer?: ReactNode;
};

/**
 * `/r/:id` (DESIGN.md 4.9, 4.13): a recipe opened from Discover or from a shared link. It is the same
 * Recipe detail as in Library, rendered by App with the same actions, so the two never drift apart.
 * Opened from a link (no back button), it adds the privacy link and the Recipetor banner.
 */
export function PublicRecipeScreen({
  recipeId,
  token,
  known,
  favorite,
  renderRecipe,
  onToggleFavorite,
  onBack,
  onOpenPrivacy,
}: {
  recipeId: string;
  token: string | null;
  /** The recipe as the Library has it, with the reader's rating and permissions. */
  known?: Recipe;
  favorite: (recipe: Recipe) => boolean;
  renderRecipe: (recipe: Recipe, view: RecipeView) => ReactNode;
  onToggleFavorite: (recipe: Recipe) => void;
  /** Absent when the page was opened from a link: an entry page has no back button (DESIGN.md 4.13). */
  onBack?: () => void;
  onOpenPrivacy: () => void;
}) {
  const t = useT();
  const [fetched, setFetched] = useState<Recipe | null>(null);
  const [failed, setFailed] = useState(false);
  const [servings, setServings] = useState<number | null>(null);
  const [showPosts, setShowPosts] = useState(false);
  const hasKnown = Boolean(known);

  useEffect(() => {
    setServings(null);
    setShowPosts(false);
  }, [recipeId]);

  useEffect(() => {
    if (hasKnown) return;
    let active = true;
    setFailed(false);
    apiFetch<{ recipe: PublicRecipe }>(`/api/public/recipes/${recipeId}`, { token })
      .then((data) => active && setFetched(asRecipe(data.recipe)))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [recipeId, token, hasKnown]);

  const recipe = known ?? (fetched?.id === recipeId ? fetched : null);
  if (!recipe) {
    return (
      <div className="public-recipe ui-root">
        <PushedNavBar title={t("screen.recipe")} onBack={onBack} />
        {failed ? (
          <EmptyState icon="lock" title={t("public.unavailable.title")} message={t("public.unavailable.message")} />
        ) : (
          <div className="public-recipe-loading">
            <SkeletonRows count={4} />
          </div>
        )}
      </div>
    );
  }

  if (showPosts) return <OriginalVideosScreen recipe={recipe} onBack={() => setShowPosts(false)} />;

  const entry = !onBack;
  return renderRecipe(recipe, {
    servings: servings ?? recipeBaseServings(recipe),
    onServingsChange: (value) => setServings(Math.max(1, value)),
    onBack,
    onOpenPosts: () => setShowPosts(true),
    footer: entry ? (
      <>
        <p className="public-privacy">
          <button type="button" className="ui-btn text ui-press" onClick={onOpenPrivacy}>
            <span>{t("public.privacyLink")}</span>
          </button>
        </p>
        {!favorite(recipe) && (
          <div className="public-banner ui-glass" role="complementary" aria-label={t("public.banner.label")}>
            <img src="/favicon.svg" alt="" width={36} height={36} />
            <span className="public-banner-text">
              <span className="public-banner-title">Recipetor</span>
              <span className="public-banner-sub">{t("public.banner.sub")}</span>
            </span>
            <Button small onClick={() => onToggleFavorite(recipe)}>
              {t("discover.save")}
            </Button>
          </div>
        )}
      </>
    ) : undefined,
  });
}
