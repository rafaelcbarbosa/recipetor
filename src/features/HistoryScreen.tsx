import { EmptyState, PushedNavBar, RecipeRow, Section } from "../ui";
import { recipeSubtitle, type HistoryEntry, type Recipe } from "../lib/recipe";
import { groupByDay } from "../lib/time";
import { localizeRecipe } from "../lib/language";
import { useT } from "../lib/i18n";

/** History (DESIGN.md 4.8): pushed from Account; recipes you added or edited, one section per day. */
export function HistoryScreen({
  entries,
  resolve,
  isFavorite,
  onBack,
  onOpen,
  onToggleFavorite,
}: {
  entries: HistoryEntry[];
  /** The freshest copy of a recipe (from the Library) for an entry. */
  resolve: (entry: HistoryEntry) => Recipe;
  isFavorite: (recipe: Recipe) => boolean;
  onBack: () => void;
  onOpen: (recipe: Recipe) => void;
  onToggleFavorite: (recipe: Recipe) => void;
}) {
  const t = useT();
  const reader = t.language;
  const groups = groupByDay(entries, (entry) => entry.createdAt);
  return (
    <div className="history-screen ui-root">
      <PushedNavBar title={t("screen.history")} onBack={onBack} />
      {entries.length === 0 ? (
        <EmptyState icon="clock" title={t("history.empty.title")} message={t("history.empty.message")} />
      ) : (
        groups.map((group) => (
          <Section key={group.label} header={group.label}>
            {group.items.map((entry) => {
              const recipe = resolve(entry);
              return (
                <RecipeRow
                  key={`${entry.id}-${entry.createdAt}`}
                  title={localizeRecipe(recipe, reader).recipe.title}
                  imageUrl={recipe.imageUrl}
                  meta={`${entry.action === "updated" ? t("history.edited") : t("history.added")} · ${recipeSubtitle(recipe)}`}
                  rating={recipe.ratingAvg ?? null}
                  ratingCount={recipe.ratingCount ?? 0}
                  favorite={isFavorite(recipe)}
                  onOpen={() => onOpen(recipe)}
                  onToggleFavorite={() => onToggleFavorite(recipe)}
                />
              );
            })}
          </Section>
        ))
      )}
    </div>
  );
}
