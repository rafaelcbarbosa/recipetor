import { useEffect, useState } from "react";
import { apiFetch, type PublicRecipe } from "../lib/api";
import type { Nutrition, Recipe } from "../lib/recipe";
import { Button, EmptyState, PushedNavBar, SkeletonRows } from "../ui";
import { RecipeDetail } from "./RecipeDetail";
import { OriginalVideosScreen } from "./OriginalVideosScreen";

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
    sourceUrls: recipe.sourceUrl ? [recipe.sourceUrl] : [],
    // Public recipes never name who added them (DESIGN.md 4.9).
    addedBy: "a family",
    visibility: "public",
    canEdit: false,
    canDelete: false,
    isFavorite: recipe.isFavorite,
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
  onNotice?: (message: string) => void;
}) {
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
      onNotice?.(next ? "Saved to your library." : "Removed from your library.");
    } catch (err) {
      setRecipe({ ...recipe, isFavorite: !next });
      onNotice?.(err instanceof Error ? err.message : "Couldn't update your library.");
    }
  }

  async function report(reason: string, details: string): Promise<string | null> {
    if (!recipe) return null;
    try {
      await apiFetch(`/api/public/recipes/${recipe.id}/report`, { method: "POST", token, body: JSON.stringify({ reason, details }) });
      onNotice?.("Thanks. The site admin will review it.");
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Couldn't send that report.";
    }
  }

  async function share() {
    if (!recipe) return;
    const url = `${window.location.origin}/r/${recipe.id}`;
    try {
      if (navigator.share) await navigator.share({ title: recipe.title, url });
      else {
        await navigator.clipboard.writeText(url);
        onNotice?.("Link copied.");
      }
    } catch {
      // The share sheet was dismissed.
    }
  }

  if (loading || failed || !recipe) {
    return (
      <div className="public-recipe ui-root">
        <PushedNavBar title="Recipe" onBack={onBack} />
        {loading ? (
          <div className="public-recipe-loading">
            <SkeletonRows count={4} />
          </div>
        ) : (
          <EmptyState icon="lock" title="This recipe isn't available" message="It may have been made private, or the link is wrong." />
        )}
      </div>
    );
  }

  const base = recipe.baseServings ?? 1;
  const current = servings ?? base;
  if (showPosts) return <OriginalVideosScreen recipe={asRecipe(recipe)} onBack={() => setShowPosts(false)} />;
  const credit = (
    <>
      {recipe.sharedBy || "Shared by a family"}
      {recipe.sourceUrl && (
        <>
          {" · "}
          <a href={recipe.sourceUrl} target="_blank" rel="noreferrer noopener">
            {recipe.sourceCredit ? `Source: ${recipe.sourceCredit}` : "Original post"}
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
        onReport={report}
        onNeedAuth={onNeedAuth}
        footer={
          <>
            <p className="public-privacy">
              <button type="button" className="ui-btn text ui-press" onClick={onOpenPrivacy}>
                <span>What gets shared publicly?</span>
              </button>
            </p>
            {!recipe.isFavorite && (
              <div className="public-banner ui-glass" role="complementary" aria-label="Save to Recipetor">
                <img src="/favicon.svg" alt="" width={36} height={36} />
                <span className="public-banner-text">
                  <span className="public-banner-title">Recipetor</span>
                  <span className="public-banner-sub">Save it to your library</span>
                </span>
                <Button small onClick={() => void toggleFavorite()}>
                  Save
                </Button>
              </div>
            )}
          </>
        }
      />
    </>
  );
}
