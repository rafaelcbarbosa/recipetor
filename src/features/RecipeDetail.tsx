import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AddTagChip,
  Alert,
  Button,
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
  ToolbarButton,
  ToolbarGroup,
  type MenuItem,
} from "../ui";
import { compatibleUnits, isConvertibleUnit, isKnownUnit, normalizeUnit, UNIT_GROUPS } from "../units";
import { formatKcal, formatQuantity, pluralize, recipeBaseServings, shortenUrl, type Recipe } from "../lib/recipe";
import { ReportSheet } from "./ReportSheet";

type IngredientSheet = { index: number; mode: "unit" | "quantity" };

const NO_UNIT = "No unit";
const UNIT_OPTIONS = [NO_UNIT, ...UNIT_GROUPS.flatMap((group) => group.units)];

/** True once the page has scrolled past `threshold` px. */
function useScrolledPast(threshold: number) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const onScroll = () => setPast(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return past;
}

/**
 * Recipe detail (DESIGN.md 4.2). Data and saving stay in App; this screen owns its menus and sheets.
 * Callbacks that save return an error message to show, or null when done.
 */
export function RecipeDetail({
  recipe,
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
  onCook,
  onRate,
  onAddTag,
  onSaveIngredient,
  onDelete,
  onReport,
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
  onBack: () => void;
  onToggleFavorite: () => void;
  onShare: () => void;
  onEdit: () => void;
  onVisibility: () => void;
  onCook: () => void;
  onRate: (rating: number) => void;
  onAddTag: (tag: string) => Promise<string | null>;
  onSaveIngredient: (index: number, changes: { amount?: number | null; unit?: string }) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  onReport: (reason: string, details: string) => Promise<string | null>;
  onNeedAuth: () => void;
  /** Someone else's public recipe (DESIGN.md 4.13): no rating, tags, ingredient edits or delete. */
  readOnly?: boolean;
  /** Line under the meta, e.g. "Shared by a family · Source". */
  credit?: ReactNode;
  /** Extra content at the end of the screen (the public page's banner). */
  footer?: ReactNode;
}) {
  const scrolled = useScrolledPast(240);
  const moreRef = useRef<HTMLSpanElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tagSheet, setTagSheet] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [tagError, setTagError] = useState("");
  const [sourcesSheet, setSourcesSheet] = useState(false);
  const [reportSheet, setReportSheet] = useState(false);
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
  const sources = recipe.sourceUrls?.length ? recipe.sourceUrls : (recipe.sourcePosts ?? []);

  // Per-portion nutrition stays fixed when servings change (DESIGN.md 6.2).
  const totals = recipe.nutritionPerPortion ?? recipe.totals ?? null;
  const macros = totals
    ? [
        { label: "Protein", grams: totals.protein, kcalPerGram: 4, tone: "protein" },
        { label: "Carbs", grams: totals.carbs, kcalPerGram: 4, tone: "carbs" },
        { label: "Fat", grams: totals.fat, kcalPerGram: 9, tone: "fat" },
      ]
    : [];
  const macroKcal = macros.reduce((sum, macro) => sum + (macro.grams != null ? macro.grams * macro.kcalPerGram : 0), 0);
  const percentBase = totals?.calories && totals.calories > 0 ? totals.calories : macroKcal;
  const hasNutrition = Boolean(totals) && ((totals?.calories ?? 0) > 0 || macros.some((macro) => (macro.grams ?? 0) > 0));

  const menuItems: MenuItem[] = [
    ...(recipe.canEdit ? [{ value: "edit", label: "Edit" }, { value: "visibility", label: "Visibility…" }] : []),
    ...(!recipe.canEdit && recipe.visibility === "public" ? [{ value: "report", label: "Report" }] : []),
    ...(recipe.canDelete ? [{ value: "delete", label: "Delete", destructive: true, groupStart: true }] : []),
  ];

  const meta = [
    recipe.prepTimeMinutes ? `${recipe.prepTimeMinutes} min` : null,
    `${base} ${pluralize(base, "serving")}`,
    recipe.ratingCount ? `★ ${Number(recipe.ratingAvg ?? 0).toFixed(1)} (${recipe.ratingCount})` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function onMenu(value: string) {
    setMoreOpen(false);
    if (value === "edit") onEdit();
    else if (value === "visibility") onVisibility();
    else if (value === "report") {
      if (signedIn) setReportSheet(true);
      else onNeedAuth();
    } else if (value === "delete") setConfirmDelete(true);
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
      setSheetError("Enter an amount like 200 or 0.5.");
      return;
    }
    if (amount == null && !unitDraft) {
      setSheetError("Add an amount or a unit.");
      return;
    }
    void saveIngredient({ amount, unit: unitDraft });
  }

  async function addTag() {
    const clean = tagDraft.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!clean) {
      setTagError("Type a tag first.");
      return;
    }
    if (tags.some((tag) => tag.toLowerCase() === clean.toLowerCase())) {
      setTagError("This recipe already has that tag.");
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
      <div className={`ui-nav recipe-nav${scrolled ? " is-scrolled" : ""}`}>
        <div className="ui-nav-lead">
          <ToolbarButton icon="chevron-left" label="Back" onClick={onBack} />
        </div>
        <div className="ui-nav-title" aria-hidden={!scrolled}>
          {recipe.title}
        </div>
        <div className="ui-nav-trail">
          <ToolbarGroup>
            <ToolbarButton bare label={favorite ? "Remove from favorites" : "Add to favorites"} onClick={onToggleFavorite}>
              <Icon name="heart" size={20} filled={favorite} className={favorite ? "recipe-nav-fav" : undefined} />
            </ToolbarButton>
            <ToolbarButton bare icon="share" label="Share" onClick={onShare} />
          </ToolbarGroup>
          {menuItems.length > 0 && (
            <span ref={moreRef} className="ui-menu-anchor">
              <ToolbarButton icon="ellipsis" label="More" onClick={() => setMoreOpen((open) => !open)} />
            </span>
          )}
        </div>
      </div>
      {moreOpen && moreRef.current && (
        <Menu anchor={moreRef.current} label="More" items={menuItems} onSelect={onMenu} onClose={() => setMoreOpen(false)} />
      )}

      <div className="recipe-hero-wrap">
        <RecipeHero src={recipe.imageUrl} />
      </div>

      <header className="recipe-title-block">
        <h1>{recipe.title}</h1>
        <p>{meta}</p>
        {credit && <p className="recipe-credit">{credit}</p>}
        {recipe.description && readOnly && <p className="recipe-description">{recipe.description}</p>}
      </header>

      <div className="ui-tags recipe-tags">
        {meal && <TagChip meal>{meal}</TagChip>}
        {recipe.cuisine && <TagChip>{recipe.cuisine}</TagChip>}
        {tags.map((tag) => (
          <TagChip key={tag}>{tag}</TagChip>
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

      <div className="recipe-cook">
        <Button block icon="chef-hat" onClick={onCook}>
          Start cooking
        </Button>
      </div>

      {!readOnly && (
      <Section>
        <li className="ui-row-item">
          <div className="ui-row recipe-rating">
            <span className="ui-row-text">Your rating</span>
            <span className="recipe-stars" role="group" aria-label="Your rating">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  className="recipe-star ui-press"
                  aria-label={`${value} ${pluralize(value, "star")}`}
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

      <div className="recipe-heading">
        <h2>Ingredients</h2>
        <span className="recipe-servings">
          <span>
            {servings} {pluralize(servings, "serving")}
          </span>
          <Stepper label="servings" value={servings} min={1} max={1000} onChange={onServingsChange} />
        </span>
      </div>
      <Section footer="Amounts update with the number of servings.">
        {(recipe.ingredients ?? []).map((ingredient, index) => {
          const amount = ingredient.amount != null ? ingredient.amount * scale : null;
          const kcal = ingredient.nutrition?.calories != null ? ingredient.nutrition.calories * scale : null;
          const amountText = [amount != null ? formatQuantity(amount) : null, ingredient.unit || null].filter(Boolean).join(" ");
          const needsQuantity = ingredient.amount == null || !ingredient.unit;
          const canChangeUnit = ingredient.amount != null && isConvertibleUnit(ingredient.unit);
          const label = needsQuantity
            ? `Add amount or unit for ${ingredient.name}`
            : `Change unit for ${ingredient.name}, now ${amountText}`;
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
                    {amountText || "Add"}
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
            <h2>Per portion</h2>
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
                        {macro.grams != null ? `${formatQuantity(macro.grams)} g · ${percent}%` : "—"}
                      </span>
                    </div>
                  );
                })}
                {(recipe.allergenTags?.length ?? 0) > 0 && (
                  <div className="ui-tags recipe-allergens" aria-label="Contains">
                    {recipe.allergenTags?.map((tag) => (
                      <TagChip key={tag}>{tag}</TagChip>
                    ))}
                  </div>
                )}
              </div>
            </li>
          </Section>
        </>
      )}
      {!hasNutrition && (recipe.allergenTags?.length ?? 0) > 0 && (
        <Section header="Contains">
          <li className="ui-row-item">
            <div className="ui-row ui-tags">
              {recipe.allergenTags?.map((tag) => (
                <TagChip key={tag}>{tag}</TagChip>
              ))}
            </div>
          </li>
        </Section>
      )}

      <div className="recipe-heading">
        <h2>Steps</h2>
      </div>
      <ol className="recipe-steps">
        {(recipe.steps ?? []).map((step, index) => (
          <li key={`${index}-${step}`}>
            <span className="recipe-step-num" aria-hidden="true">
              {index + 1}
            </span>
            <span>
              {step}
              {recipe.stepJobs?.[index] && <span className="recipe-step-job">Kid job: {recipe.stepJobs[index]}</span>}
            </span>
          </li>
        ))}
      </ol>

      {sources.length > 0 && (
        <Section>
          <Row
            title={`Found in ${sources.length} Instagram ${pluralize(sources.length, "post")}`}
            chevron
            onClick={() => setSourcesSheet(true)}
          />
        </Section>
      )}

      {recipe.canDelete && !readOnly && (
        <Section>
          <Row title="Delete recipe" destructive centered onClick={() => setConfirmDelete(true)} />
        </Section>
      )}

      {footer}

      {tagSheet && (
        <Sheet title="Add Tag" detent="medium" grouped onClose={() => setTagSheet(false)} onConfirm={() => void addTag()} confirmLabel="Add tag" busy={busy}>
          <Section
            footer={tagError || (recipe.canEdit ? "Everyone who can see this recipe sees its tags." : "Saved on this device only.")}
            error={Boolean(tagError)}
          >
            <TextRow
              label="Tag"
              value={tagDraft}
              onChange={(value) => {
                setTagDraft(value);
                setTagError("");
              }}
              placeholder="e.g. Weeknight"
              maxLength={40}
              enterKeyHint="done"
              error={Boolean(tagError)}
            />
          </Section>
        </Sheet>
      )}

      {sourcesSheet && (
        <Sheet title="Instagram Posts" detent="medium" grouped onClose={() => setSourcesSheet(false)}>
          <Section>
            {sources.map((url) => (
              <li className="ui-row-item" key={url}>
                <a className="ui-row recipe-source" href={url} target="_blank" rel="noreferrer">
                  <span className="ui-row-text">{shortenUrl(url)}</span>
                  <Icon name="external-link" size={17} />
                </a>
              </li>
            ))}
          </Section>
        </Sheet>
      )}

      {ingredientSheet && sheetIngredient && (
        <Sheet
          title={ingredientSheet.mode === "unit" ? "Change Unit" : "Amount & Unit"}
          detent="medium"
          grouped
          onClose={() => setIngredientSheet(null)}
          onConfirm={ingredientSheet.mode === "quantity" ? saveQuantity : undefined}
          confirmLabel="Save"
          busy={busy}
        >
          {ingredientSheet.mode === "unit" ? (
            <Section
              header={sheetIngredient.name}
              footer={sheetError || "Converting keeps the same quantity and calories."}
              error={Boolean(sheetError)}
            >
              {compatibleUnits(sheetIngredient.unit).map((unit) => (
                <Row
                  key={unit}
                  title={unit}
                  onClick={() => void saveIngredient({ unit })}
                  trailing={normalizeUnit(sheetIngredient.unit) === unit ? <Icon name="check" size={20} /> : undefined}
                />
              ))}
            </Section>
          ) : (
            <Section header={sheetIngredient.name} footer={sheetError || "Saved to the recipe for everyone."} error={Boolean(sheetError)}>
              <TextRow
                label="Amount"
                value={amountDraft}
                onChange={(value) => {
                  setAmountDraft(value);
                  setSheetError("");
                }}
                placeholder="e.g. 200"
                inputMode="decimal"
                enterKeyHint="done"
                error={Boolean(sheetError)}
              />
              <PickerRow
                label="Unit"
                value={unitDraft || NO_UNIT}
                options={unitDraft && !isKnownUnit(unitDraft) ? [...UNIT_OPTIONS, unitDraft] : UNIT_OPTIONS}
                onChange={(value) => setUnitDraft(value === NO_UNIT ? "" : value)}
              />
            </Section>
          )}
        </Sheet>
      )}

      {reportSheet && (
        <ReportSheet
          onClose={() => setReportSheet(false)}
          onSend={async (reason, details) => {
            const error = await onReport(reason, details);
            if (!error) setReportSheet(false);
            return error;
          }}
        />
      )}

      {confirmDelete && (
        <Alert
          title="Delete recipe?"
          message="This removes it for everyone. You can't undo this."
          onDismiss={() => setConfirmDelete(false)}
          actions={[
            { label: "Cancel", kind: "gray", onClick: () => setConfirmDelete(false) },
            {
              label: "Delete",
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
