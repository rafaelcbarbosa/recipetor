import { useEffect, useState } from "react";
import { apiFetch, type PublicRecipe } from "../lib/api";
import type { Nutrition, Recipe } from "../lib/recipe";
import { Button, EmptyState, PushedNavBar, SkeletonRows } from "../ui";
import { RecipeDetail } from "./RecipeDetail";
import { OriginalVideosScreen } from "./OriginalVideosScreen";
import { sharedByText } from "./DiscoverScreen";
import { useT } from "../lib/i18n";

/** The public recipe in the shape the shared recipe screen uses; never editable here. */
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

/** Public recipe (DESIGN.md 4.13): `/r/:id`, the recipe detail layout without owner actions, plus a save banner. */
export function PublicRecipeScreen({
  recipeId,
  token,
  onBack,
  onNeedAuth,
  onOpenPrivacy,
  onNotice,
}: {
  recipeId: string;
  token: string | null;
  /** Absent when the page was opened from a link: an entry page has no back button (DESIGN.md 4.13). */
  onBack?: () => void;
  onNeedAuth: () => void;
  onOpenPrivacy: () => void;
  onNotice?: (message: string, error?: boolean) => void;
}) {
  const t = useT();
  const [recipe, setRecipe] = useState<PublicRecipe | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [servings, setServings] = useState<number | null>(null);
  const [showPosts, setShowPosts] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ recipe: PublicRecipe }>(`/api/public/recipes/${recipeId}`, { token })
      .then((data) => {
        setRecipe(data.recipe);
        setServings(data.recipe.baseServings ?? null);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [recipeId, token]);

  async function toggleFavorite() {
    if (!token) {
      onNeedAuth();
      return;
    }
    if (!recipe) return;
    const next = !recipe.isFavorite;
    setRecipe({ ...recipe, isFavorite: next });
    try {
      await apiFetch(`/api/public/recipes/${recipe.id}/favorite`, { method: next ? "POST" : "DELETE", token });
      onNotice?.(next ? t("public.saved") : t("public.removed"));
    } catch (err) {
      setRecipe({ ...recipe, isFavorite: !next });
      onNotice?.(err instanceof Error ? err.message : t("public.saveFailed"), true);
    }
  }

  async function share() {
    if (!recipe) return;
    const url = `${window.location.origin}/r/${recipe.id}`;
    try {
      if (navigator.share) await navigator.share({ title: recipe.title, url });
      else {
        await navigator.clipboard.writeText(url);
        onNotice?.(t("public.linkCopied"));
      }
    } catch {
      // The share sheet was dismissed.
    }
  }

  if (loading || failed || !recipe) {
    return (
      <div className="public-recipe ui-root">
        <PushedNavBar title={t("screen.recipe")} onBack={onBack} />
        {loading ? (
          <div className="public-recipe-loading">
            <SkeletonRows count={4} />
          </div>
        ) : (
          <EmptyState icon="lock" title={t("public.unavailable.title")} message={t("public.unavailable.message")} />
        )}
      </div>
    );
  }

  const base = recipe.baseServings ?? 1;
  const current = servings ?? base;
  if (showPosts) return <OriginalVideosScreen recipe={asRecipe(recipe)} onBack={() => setShowPosts(false)} />;
  const credit = (
    <>
      {sharedByText(recipe.sharedBy, t)}
      {recipe.sourceUrl && (
        <>
          {" · "}
          <a href={recipe.sourceUrl} target="_blank" rel="noreferrer noopener">
            {recipe.sourceCredit ? t("public.source", { credit: recipe.sourceCredit }) : t("public.originalPost")}
          </a>
        </>
      )}
    </>
  );

  return (
    <>
      <RecipeDetail
        recipe={asRecipe(recipe)}
        favorite={Boolean(recipe.isFavorite)}
        servings={current}
        extraTags={[]}
        signedIn={Boolean(token)}
        readOnly
        credit={credit}
        onServingsChange={(value) => setServings(Math.max(1, value))}
        onBack={onBack}
        onToggleFavorite={() => void toggleFavorite()}
        onShare={() => void share()}
        onEdit={() => undefined}
        onVisibility={() => undefined}
        onOpenPosts={() => setShowPosts(true)}
        onRate={() => undefined}
        onAddTag={async () => null}
        onSaveIngredient={async () => null}
        onDelete={async () => null}
        onNeedAuth={onNeedAuth}
        footer={
          <>
            <p className="public-privacy">
              <button type="button" className="ui-btn text ui-press" onClick={onOpenPrivacy}>
                <span>{t("public.privacyLink")}</span>
              </button>
            </p>
            {!recipe.isFavorite && (
              <div className="public-banner ui-glass" role="complementary" aria-label={t("public.banner.label")}>
                <img src="/favicon.svg" alt="" width={36} height={36} />
                <span className="public-banner-text">
                  <span className="public-banner-title">Recipetor</span>
                  <span className="public-banner-sub">{t("public.banner.sub")}</span>
                </span>
                <Button small onClick={() => void toggleFavorite()}>
                  {t("discover.save")}
                </Button>
              </div>
            )}
          </>
        }
      />
    </>
  );
}
