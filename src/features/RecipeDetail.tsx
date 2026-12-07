import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActionBar,
  ActionButton,
  AddTagChip,
  Alert,
  Icon,
  Menu,
  PickerRow,
  RecipeHero,
  Row,
  Section,
  Sheet,
  Stepper,
  TagChip,
  TextRow,
  type MenuItem,
} from "../ui";
import { compatibleUnits, isConvertibleUnit, isKnownUnit, normalizeUnit, UNIT_GROUPS } from "../units";
import { addedByName, formatKcal, formatQuantity, recipeBaseServings, recipeSources, type Recipe } from "../lib/recipe";
import { localizeRecipe, translationNote } from "../lib/language";
import { formatNumber, useT } from "../lib/i18n";
import { allergenLabel, cuisineLabel, dietLabel, mealLabel, unitLabel } from "../lib/tags";

type IngredientSheet = { index: number; mode: "unit" | "quantity" };

/** The "no unit" choice in the unit picker; never saved. */
const NO_UNIT = "";
const UNIT_OPTIONS = [NO_UNIT, ...UNIT_GROUPS.flatMap((group) => group.units)];

/**
 * Recipe detail (DESIGN.md 4.2). Data and saving stay in App; this screen owns its menus and sheets.
 * Callbacks that save return an error message to show, or null when done.
 */
export function RecipeDetail({
  recipe: storedRecipe,
  favorite,
  servings,
  extraTags,
  signedIn,
  onServingsChange,
  onBack,
  onToggleFavorite,
  onShare,
  onEdit,
  onVisibility,
  onOpenPosts,
  onRate,
  onAddTag,
  onSaveIngredient,
  onDelete,
  onNeedAuth,
  readOnly = false,
  credit,
  footer,
}: {
  recipe: Recipe;
  favorite: boolean;
  servings: number;
  /** Tags added on this device for a recipe the user can't edit. */
  extraTags: string[];
  signedIn: boolean;
  onServingsChange: (servings: number) => void;
  /** Absent on an entry page (a shared recipe opened from a link, DESIGN.md 4.13). */
  onBack?: () => void;
  onToggleFavorite: () => void;
  onShare: () => void;
  onEdit: () => void;
  onVisibility: () => void;
  /** Pushes Original videos (DESIGN.md 4.2.1); without it the "Watch the original videos" row is hidden. */
  onOpenPosts?: () => void;
  onRate: (rating: number) => void;
  onAddTag: (tag: string) => Promise<string | null>;
  onSaveIngredient: (index: number, changes: { amount?: number | null; unit?: string }) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  onNeedAuth: () => void;
  /** Someone else's public recipe (DESIGN.md 4.13): no rating, tags, ingredient edits or delete. */
  readOnly?: boolean;
  /** Line under the meta, e.g. "Shared by a family · Source". */
  credit?: ReactNode;
  /** Extra content at the end of the screen (the public page's banner). */
  footer?: ReactNode;
}) {
  const t = useT();
  const moreRef = useRef<HTMLSpanElement>(null);
  // Shown in the reader's language when a translation exists; "Show original" switches back (DESIGN.md 2.9).
  const reader = t.language;
  const [showOriginal, setShowOriginal] = useState(false);
  const localized = localizeRecipe(storedRecipe, reader);
  const recipe = showOriginal ? storedRecipe : localized.recipe;
  const note = localized.from ? translationNote(localized.from, reader, showOriginal) : null;
  const [moreOpen, setMoreOpen] = useState(false);
  const [tagSheet, setTagSheet] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [tagError, setTagError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ingredientSheet, setIngredientSheet] = useState<IngredientSheet | null>(null);
  const [amountDraft, setAmountDraft] = useState("");
  const [unitDraft, setUnitDraft] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [busy, setBusy] = useState(false);

  const base = recipeBaseServings(recipe);
  const scale = base > 0 ? servings / base : 1;
  const rating = recipe.myRating ?? 0;
  const meal = recipe.mealTypes?.[0] ?? (recipe.category && recipe.category !== "Other" ? recipe.category : "");
  const tags = useMemo(
    () =>
      Array.from(
        new Map(
          [...(recipe.dietTags ?? []), ...(recipe.customTags ?? []), ...extraTags].map((tag) => [tag.toLowerCase(), tag]),
        ).values(),
      ),
    [recipe.dietTags, recipe.customTags, extraTags],
  );
  const sources = recipeSources(recipe);

  // Per-portion nutrition stays fixed when servings change (DESIGN.md 6.2).
  const totals = recipe.nutritionPerPortion ?? recipe.totals ?? null;
  const macros = totals
    ? [
        { label: t("nutrition.protein"), grams: totals.protein, kcalPerGram: 4, tone: "protein" },
        { label: t("nutrition.carbs"), grams: totals.carbs, kcalPerGram: 4, tone: "carbs" },
        { label: t("nutrition.fat"), grams: totals.fat, kcalPerGram: 9, tone: "fat" },
      ]
    : [];
  const macroKcal = macros.reduce((sum, macro) => sum + (macro.grams != null ? macro.grams * macro.kcalPerGram : 0), 0);
  const percentBase = totals?.calories && totals.calories > 0 ? totals.calories : macroKcal;
  const hasNutrition = Boolean(totals) && ((totals?.calories ?? 0) > 0 || macros.some((macro) => (macro.grams ?? 0) > 0));

  const menuItems: MenuItem[] = [
    ...(recipe.canEdit ? [{ value: "edit", label: t("recipe.menu.edit") }, { value: "visibility", label: t("recipe.menu.visibility") }] : []),
    ...(recipe.canDelete ? [{ value: "delete", label: t("common.delete"), destructive: true, groupStart: true }] : []),
  ];

  const meta = [
    recipe.prepTimeMinutes ? t("recipe.minutes", { minutes: recipe.prepTimeMinutes }) : null,
    t("recipe.servings", { count: base }),
    recipe.ratingCount
      ? `★ ${formatNumber(Number(recipe.ratingAvg ?? 0), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${formatNumber(recipe.ratingCount)})`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function onMenu(value: string) {
    setMoreOpen(false);
    if (value === "edit") onEdit();
    else if (value === "visibility") onVisibility();
    else if (value === "delete") setConfirmDelete(true);
  }

  function openIngredient(index: number, mode: IngredientSheet["mode"]) {
    if (!signedIn) {
      onNeedAuth();
      return;
    }
    const ingredient = recipe.ingredients?.[index];
    if (!ingredient) return;
    setAmountDraft(ingredient.amount != null ? String(ingredient.amount) : "");
    setUnitDraft(normalizeUnit(ingredient.unit || ""));
    setSheetError("");
    setIngredientSheet({ index, mode });
  }

  async function saveIngredient(changes: { amount?: number | null; unit?: string }) {
    if (!ingredientSheet || busy) return;
    setBusy(true);
    const error = await onSaveIngredient(ingredientSheet.index, changes);
    setBusy(false);
    if (error) setSheetError(error);
    else setIngredientSheet(null);
  }

  function saveQuantity() {
    const raw = amountDraft.trim().replace(",", ".");
    const amount = raw === "" ? null : Number(raw);
    if (amount != null && (!Number.isFinite(amount) || amount < 0)) {
      setSheetError(t("ingredient.error.amount"));
      return;
    }
    if (amount == null && !unitDraft) {
      setSheetError(t("ingredient.error.empty"));
      return;
    }
    void saveIngredient({ amount, unit: unitDraft });
  }

  async function addTag() {
    const clean = tagDraft.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!clean) {
      setTagError(t("tags.error.empty"));
      return;
    }
    if (tags.some((tag) => tag.toLowerCase() === clean.toLowerCase())) {
      setTagError(t("tags.error.duplicate"));
      return;
    }
    setBusy(true);
    const error = await onAddTag(clean);
    setBusy(false);
    if (error) {
      setTagError(error);
      return;
    }
    setTagDraft("");
    setTagSheet(false);
  }

  const sheetIngredient = ingredientSheet ? recipe.ingredients?.[ingredientSheet.index] : null;

  return (
    <div className="recipe-detail ui-root">
      {/* Action bar (DESIGN.md 3.16): nothing over the hero; back and actions sit at the bottom. */}
      <ActionBar onBack={onBack}>
        <ActionButton
          icon="heart"
          label={favorite ? t("recipe.favorite.remove") : t("recipe.favorite.add")}
          selected={favorite}
          onClick={onToggleFavorite}
        />
        <ActionButton icon="share" label={t("screen.share")} onClick={onShare} />
        {menuItems.length > 0 && (
          <span ref={moreRef} className="ui-menu-anchor">
            <ActionButton icon="ellipsis" label={t("common.more")} onClick={() => setMoreOpen((open) => !open)} />
          </span>
        )}
      </ActionBar>
      {moreOpen && moreRef.current && (
        <Menu anchor={moreRef.current} label={t("common.more")} items={menuItems} onSelect={onMenu} onClose={() => setMoreOpen(false)} />
      )}

      <div className="recipe-hero-wrap">
        <RecipeHero src={recipe.imageUrl} />
      </div>

      <header className="recipe-title-block">
        <h1>{recipe.title}</h1>
        <p>{meta}</p>
        {note && (
          <p className="recipe-translated">
            <Icon name="globe" size={15} />
            <span>
              {note.text} ·{" "}
              <button type="button" className="recipe-translated-toggle" onClick={() => setShowOriginal((value) => !value)}>
                {note.action}
              </button>
            </span>
          </p>
        )}
        {credit && <p className="recipe-credit">{credit}</p>}
        {recipe.description && readOnly && <p className="recipe-description">{recipe.description}</p>}
      </header>

      {/* Watch the original videos, tags and rating; side by side on wide screens (DESIGN.md 4.20). */}
      <div className="recipe-top">
      {onOpenPosts && sources.length > 0 && (
        <div className="recipe-watch">
          <Section>
            <Row
            icon="play"
            headline
            title={t("recipe.watch")}
            subtitle={
              recipe.addedBy
                ? t("recipe.addedBy", { name: addedByName(recipe.addedBy) })
                : t("recipe.foundIn", { count: sources.length })
            }
            chevron
            onClick={onOpenPosts}
            />
          </Section>
        </div>
      )}

      <div className="ui-tags recipe-tags">
        {meal && <TagChip meal>{mealLabel(meal, reader)}</TagChip>}
        {recipe.cuisine && <TagChip>{cuisineLabel(recipe.cuisine, reader)}</TagChip>}
        {tags.map((tag) => (
          // Diet tags are the app's own words; custom tags are people's content and stay as written.
          <TagChip key={tag}>{dietLabel(tag, reader)}</TagChip>
        ))}
        {!readOnly && (
          <AddTagChip
            onClick={() => {
              setTagDraft("");
              setTagError("");
              setTagSheet(true);
            }}
          />
        )}
      </div>

      {!readOnly && (
      <Section>
        <li className="ui-row-item">
          <div className="ui-row recipe-rating">
            <span className="ui-row-text">{t("recipe.yourRating")}</span>
            <span className="recipe-stars" role="group" aria-label={t("recipe.yourRating")}>
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  className="recipe-star ui-press"
                  aria-label={t("recipe.stars", { count: value })}
                  aria-pressed={rating === value}
                  onClick={() => onRate(value)}
                >
                  <Icon name="star" size={24} filled={rating >= value} />
                </button>
              ))}
            </span>
          </div>
        </li>
      </Section>
      )}

      </div>

      {/* Ingredients and Steps: two columns on wide screens (DESIGN.md 4.20). */}
      <div className="recipe-columns">
      <div className="recipe-column">
      <div className="recipe-heading">
        <h2>{t("recipe.ingredients")}</h2>
        <span className="recipe-servings">
          <span>{t("recipe.servings", { count: servings })}</span>
          <Stepper label={t("recipe.servingsLabel")} value={servings} min={1} max={1000} onChange={onServingsChange} />
        </span>
      </div>
      <Section footer={t("recipe.ingredients.footer")}>
        {(recipe.ingredients ?? []).map((ingredient, index) => {
          const amount = ingredient.amount != null ? ingredient.amount * scale : null;
          const kcal = ingredient.nutrition?.calories != null ? ingredient.nutrition.calories * scale : null;
          const amountText = [amount != null ? formatQuantity(amount) : null, ingredient.unit ? unitLabel(ingredient.unit, amount, reader) : null]
            .filter(Boolean)
            .join(" ");
          const needsQuantity = ingredient.amount == null || !ingredient.unit;
          const canChangeUnit = ingredient.amount != null && isConvertibleUnit(ingredient.unit);
          const label = needsQuantity
            ? t("ingredient.addAmountFor", { name: ingredient.name })
            : t("ingredient.changeUnitFor", { name: ingredient.name, amount: amountText });
          return (
            <li className="ui-row-item" key={`${ingredient.name}-${index}`}>
              <div className="ui-row recipe-ingredient">
                {!readOnly && (needsQuantity || canChangeUnit) ? (
                  <button
                    type="button"
                    className={`recipe-amount is-button ui-press${amountText ? "" : " is-missing"}`}
                    aria-label={label}
                    onClick={() => openIngredient(index, needsQuantity ? "quantity" : "unit")}
                  >
                    {amountText || t("ingredient.add")}
                  </button>
                ) : (
                  <span className="recipe-amount">{amountText || "—"}</span>
                )}
                <span className="recipe-ingredient-name">{ingredient.name}</span>
                <span className="recipe-ingredient-kcal">{kcal != null ? `${formatKcal(kcal)} kcal` : "—"}</span>
              </div>
            </li>
          );
        })}
      </Section>

      {hasNutrition && totals && (
        <>
          <div className="recipe-heading">
            <h2>{t("nutrition.perPortion")}</h2>
            <span className="recipe-kcal">{totals.calories != null ? `${formatKcal(totals.calories)} kcal` : "—"}</span>
          </div>
          <Section>
            <li className="ui-row-item">
              <div className="recipe-macros">
                {macros.map((macro) => {
                  const kcal = macro.grams != null ? macro.grams * macro.kcalPerGram : null;
                  const percent = kcal != null && percentBase > 0 ? Math.round((kcal / percentBase) * 100) : 0;
                  return (
                    <div className="recipe-macro" key={macro.label}>
                      <span>{macro.label}</span>
                      <span className="recipe-macro-track" aria-hidden="true">
                        <span className={`is-${macro.tone}`} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
                      </span>
                      <span className="recipe-macro-value">
                        {macro.grams != null ? `${formatQuantity(macro.grams)} g · ${formatNumber(percent / 100, { style: "percent" })}` : "—"}
                      </span>
                    </div>
                  );
                })}
                {(recipe.allergenTags?.length ?? 0) > 0 && (
                  <div className="ui-tags recipe-allergens" aria-label={t("nutrition.contains")}>
                    {recipe.allergenTags?.map((tag) => (
                      <TagChip key={tag}>{allergenLabel(tag, reader)}</TagChip>
                    ))}
                  </div>
                )}
              </div>
            </li>
          </Section>
        </>
      )}
      {!hasNutrition && (recipe.allergenTags?.length ?? 0) > 0 && (
        <Section header={t("nutrition.contains")}>
          <li className="ui-row-item">
            <div className="ui-row ui-tags">
              {recipe.allergenTags?.map((tag) => (
                <TagChip key={tag}>{allergenLabel(tag, reader)}</TagChip>
              ))}
            </div>
          </li>
        </Section>
      )}

      </div>
      <div className="recipe-column">
      <div className="recipe-heading">
        <h2>{t("recipe.steps")}</h2>
      </div>
      <ol className="recipe-steps">
        {(recipe.steps ?? []).map((step, index) => (
          <li key={`${index}-${step}`}>
            <span className="recipe-step-num" aria-hidden="true">
              {index + 1}
            </span>
            <span>
              {step}
              {recipe.stepJobs?.[index] && <span className="recipe-step-job">{t("recipe.kidJob", { job: recipe.stepJobs[index] })}</span>}
            </span>
          </li>
        ))}
      </ol>
      </div>
      </div>

      {recipe.canDelete && !readOnly && (
        <Section>
          <Row title={t("recipe.delete")} destructive centered onClick={() => setConfirmDelete(true)} />
        </Section>
      )}

      {footer}

      {tagSheet && (
        <Sheet title={t("tags.sheet.title")} detent="medium" grouped onClose={() => setTagSheet(false)} onConfirm={() => void addTag()} confirmLabel={t("tags.sheet.confirm")} busy={busy}>
          <Section
            footer={tagError || (recipe.canEdit ? t("tags.sheet.shared") : t("tags.sheet.device"))}
            error={Boolean(tagError)}
          >
            <TextRow
              label={t("tags.sheet.label")}
              value={tagDraft}
              onChange={(value) => {
                setTagDraft(value);
                setTagError("");
              }}
              placeholder={t("tags.sheet.placeholder")}
              maxLength={40}
              enterKeyHint="done"
              error={Boolean(tagError)}
            />
          </Section>
        </Sheet>
      )}

      {ingredientSheet && sheetIngredient && (
        <Sheet
          title={ingredientSheet.mode === "unit" ? t("ingredient.sheet.unit") : t("ingredient.sheet.quantity")}
          detent="medium"
          grouped
          onClose={() => setIngredientSheet(null)}
          onConfirm={ingredientSheet.mode === "quantity" ? saveQuantity : undefined}
          confirmLabel={t("common.save")}
          busy={busy}
        >
          {ingredientSheet.mode === "unit" ? (
            <Section
              header={sheetIngredient.name}
              footer={sheetError || t("ingredient.sheet.unitFooter")}
              error={Boolean(sheetError)}
            >
              {compatibleUnits(sheetIngredient.unit).map((unit) => (
                <Row
                  key={unit}
                  title={unitLabel(unit, null, reader)}
                  onClick={() => void saveIngredient({ unit })}
                  trailing={normalizeUnit(sheetIngredient.unit) === unit ? <Icon name="check" size={20} /> : undefined}
                />
              ))}
            </Section>
          ) : (
            <Section header={sheetIngredient.name} footer={sheetError || t("ingredient.sheet.quantityFooter")} error={Boolean(sheetError)}>
              <TextRow
                label={t("ingredient.amount")}
                value={amountDraft}
                onChange={(value) => {
                  setAmountDraft(value);
                  setSheetError("");
                }}
                placeholder={t("ingredient.amountPlaceholder")}
                inputMode="decimal"
                enterKeyHint="done"
                error={Boolean(sheetError)}
              />
              <PickerRow
                label={t("ingredient.unit")}
                value={unitDraft}
                options={unitDraft && !isKnownUnit(unitDraft) ? [...UNIT_OPTIONS, unitDraft] : UNIT_OPTIONS}
                format={(unit) => (unit === NO_UNIT ? t("ingredient.noUnit") : unitLabel(unit, null, reader))}
                onChange={setUnitDraft}
              />
            </Section>
          )}
        </Sheet>
      )}


      {confirmDelete && (
        <Alert
          title={t("recipe.delete.title")}
          message={t("recipe.delete.message")}
          onDismiss={() => setConfirmDelete(false)}
          actions={[
            { label: t("common.cancel"), kind: "gray", onClick: () => setConfirmDelete(false) },
            {
              label: t("common.delete"),
              kind: "danger",
              onClick: () => {
                setConfirmDelete(false);
                void onDelete();
              },
            },
          ]}
        />
      )}
    </div>
  );
}
