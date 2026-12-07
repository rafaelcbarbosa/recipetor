import { useMemo, useState, type ChangeEvent } from "react";
import { Alert, Button, Icon, MultilineRow, PickerRow, Row, Section, Sheet, Stepper, TextRow, Thumb } from "../ui";
import {
  emptyIngredient,
  parseSourceLink,
  validateRecipeForm,
  type IngredientDraft,
  type RecipeFormErrors,
  type RecipeFormPayload,
  type RecipeFormValues,
} from "../lib/recipeForm";
import { UNIT_GROUPS } from "../units";
import { useT } from "../lib/i18n";
import { allergenLabel, mealLabel, unitLabel } from "../lib/tags";

export const RECIPE_CATEGORIES = ["Breakfast", "Lunch", "Dinner", "Dessert", "Snack", "Other"];

export type RecipeImageChange = { file: File | null; removed: boolean };

/**
 * Manual entry ("New Recipe") and Edit recipe share this sheet (DESIGN.md 4.6).
 * `onSave` returns an error message to show at the top of the form, or null when saved.
 */
export function RecipeFormSheet({
  mode,
  initial,
  source,
  imageUrl,
  allergenOptions,
  onSave,
  onClose,
}: {
  mode: "manual" | "edit";
  initial: RecipeFormValues;
  /** Manual entry: the post that failed, attached as the recipe's source. */
  source?: { url: string; label: string; thumbnailUrl: string | null };
  /** Edit: the recipe's current photo. */
  imageUrl?: string | null;
  allergenOptions: string[];
  onSave: (payload: RecipeFormPayload, image: RecipeImageChange) => Promise<string | null>;
  onClose: () => void;
}) {
  const t = useT();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<RecipeFormErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageRemoved, setImageRemoved] = useState(false);
  const [newLink, setNewLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [kcalOpen, setKcalOpen] = useState<Set<number>>(
    () => new Set(initial.ingredients.flatMap((item, index) => (item.kcal ? [index] : []))),
  );

  const dirty = useMemo(
    () => JSON.stringify(values) !== JSON.stringify(initial) || Boolean(imageFile) || imageRemoved,
    [values, initial, imageFile, imageRemoved],
  );
  const allergenChoices = useMemo(
    () => [...allergenOptions, ...initial.allergens.filter((tag) => !allergenOptions.includes(tag))],
    [allergenOptions, initial.allergens],
  );

  const set = <K extends keyof RecipeFormValues>(key: K, value: RecipeFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const setIngredient = (index: number, patch: Partial<IngredientDraft>) =>
    set(
      "ingredients",
      values.ingredients.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );

  function requestClose() {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  async function submit() {
    if (saving) return;
    const result = validateRecipeForm(values, mode);
    setErrors(result.errors);
    setSubmitError("");
    if (!result.payload) return;
    setSaving(true);
    const error = await onSave(result.payload, { file: imageFile, removed: imageRemoved });
    setSaving(false);
    if (error) setSubmitError(error);
  }

  function onImagePicked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setImageRemoved(false);
  }

  function addLink() {
    const parsed = parseSourceLink(newLink);
    if ("error" in parsed) {
      setLinkError(parsed.error);
      return;
    }
    if (values.links.includes(parsed.url)) {
      setLinkError(t("form.link.duplicate"));
      return;
    }
    setLinkError("");
    set("links", [...values.links, parsed.url]);
    setNewLink("");
  }

  const shownImage = imagePreview ?? (imageRemoved ? null : (imageUrl ?? null));

  return (
    <>
      <Sheet
        title={mode === "manual" ? t("form.title.manual") : t("form.title.edit")}
        detent="large"
        grouped
        onClose={requestClose}
        onConfirm={() => void submit()}
        confirmLabel={t("common.save")}
        busy={saving}
      >
        <div className="recipe-form">
          {submitError && (
            <p className="ui-section-footer is-error recipe-form-error" role="alert">
              {submitError}
            </p>
          )}

          {mode === "manual" && source && (
            <Section header={t("form.source")} footer={t("form.source.footer")}>
              <Row
                leading={<Thumb src={source.thumbnailUrl} size={56} />}
                title={
                  <a className="recipe-form-link" href={source.url} target="_blank" rel="noreferrer">
                    {source.label}
                  </a>
                }
              />
            </Section>
          )}

          <Section header={t("form.details")} footer={errors.details} error={Boolean(errors.details)}>
            <TextRow
              label={t("form.titleField")}
              value={values.title}
              onChange={(value) => set("title", value)}
              placeholder={t("common.required")}
              maxLength={150}
              enterKeyHint="next"
              error={Boolean(errors.details) && !values.title.trim()}
            />
            <PickerRow
              label={t("form.category")}
              value={values.category}
              options={RECIPE_CATEGORIES}
              format={(category) => mealLabel(category, t.language)}
              onChange={(value) => set("category", value)}
            />
            <TextRow
              label={t("library.filter.cuisine")}
              value={values.cuisine}
              onChange={(value) => set("cuisine", value)}
              placeholder={t("form.cuisinePlaceholder")}
              maxLength={50}
              enterKeyHint="next"
            />
            <Row
              title={t("form.servings")}
              trailing={
                <>
                  <span>{values.servings ?? "–"}</span>
                  <Stepper
                    label={t("recipe.servingsLabel")}
                    value={values.servings ?? 0}
                    min={0}
                    max={1000}
                    onChange={(value) => set("servings", value <= 0 ? null : value)}
                  />
                </>
              }
            />
            <TextRow
              label={t("form.prep")}
              value={values.prep}
              onChange={(value) => set("prep", value.replace(/[^\d]/g, ""))}
              placeholder={t("common.optional")}
              inputMode="numeric"
              enterKeyHint="next"
              suffix="min"
              error={errors.details === t("form.error.prep")}
            />
          </Section>

          <Section header={t("form.description")}>
            <MultilineRow
              label={t("form.description")}
              value={values.description}
              onChange={(value) => set("description", value)}
              placeholder={t("common.optional")}
              maxLength={500}
            />
          </Section>

          {mode === "edit" && (
            <Section header={t("form.photo")}>
              <li className="ui-row-item">
                <div className="ui-row recipe-form-photo">
                  <Thumb src={shownImage} size={60} />
                  <label className="ui-btn ui-press text">
                    <span>{t("form.photo.choose")}</span>
                    <input type="file" accept="image/*" className="ui-sr" onChange={onImagePicked} />
                  </label>
                  {shownImage && (
                    <Button
                      kind="text"
                      destructive
                      onClick={() => {
                        setImageFile(null);
                        setImagePreview(null);
                        setImageRemoved(true);
                      }}
                    >
                      {t("common.remove")}
                    </Button>
                  )}
                </div>
              </li>
            </Section>
          )}

          {mode === "manual" && (
            <Section header={t("recipe.ingredients")} footer={errors.ingredients} error={Boolean(errors.ingredients)}>
              {values.ingredients.map((item, index) => (
                <li className="ui-row-item" key={index}>
                  <div className="ui-field-row recipe-form-ingredient">
                    <input
                      className="recipe-form-amount"
                      aria-label={t("form.ingredient.amount", { n: index + 1 })}
                      inputMode="decimal"
                      placeholder={t("form.ingredient.qty")}
                      value={item.amount}
                      onChange={(event) => setIngredient(index, { amount: event.target.value })}
                    />
                    <select
                      className="recipe-form-unit"
                      aria-label={t("form.ingredient.unit", { n: index + 1 })}
                      value={item.unit}
                      onChange={(event) => setIngredient(index, { unit: event.target.value })}
                    >
                      <option value="">–</option>
                      {UNIT_GROUPS.map((group) => (
                        <optgroup key={group.label} label={t(`unitGroup.${group.label.toLowerCase() as "weight" | "volume" | "count"}`)}>
                          {group.units.map((unit) => (
                            <option key={unit} value={unit}>
                              {unitLabel(unit, null, t.language)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <input
                      className="recipe-form-name"
                      aria-label={t("form.ingredient.name", { n: index + 1 })}
                      placeholder={t("form.ingredient.placeholder")}
                      maxLength={250}
                      enterKeyHint="next"
                      value={item.name}
                      onChange={(event) => setIngredient(index, { name: event.target.value })}
                    />
                    <button
                      type="button"
                      className="recipe-form-icon ui-press"
                      aria-label={t("form.ingredient.caloriesFor", { n: index + 1 })}
                      aria-expanded={kcalOpen.has(index)}
                      onClick={() =>
                        setKcalOpen((current) => {
                          const next = new Set(current);
                          if (next.has(index)) next.delete(index);
                          else next.add(index);
                          return next;
                        })
                      }
                    >
                      <Icon name={kcalOpen.has(index) ? "chevron-down" : "chevron-right"} size={17} />
                    </button>
                    <button
                      type="button"
                      className="recipe-form-icon is-remove ui-press"
                      aria-label={t("form.ingredient.remove", { n: index + 1 })}
                      disabled={values.ingredients.length <= 1}
                      onClick={() => set("ingredients", values.ingredients.filter((_, i) => i !== index))}
                    >
                      <Icon name="minus-circle" size={22} />
                    </button>
                  </div>
                  {kcalOpen.has(index) && (
                    <div className="ui-field-row recipe-form-kcal">
                      <input
                        aria-label={t("form.ingredient.calories", { n: index + 1 })}
                        inputMode="decimal"
                        placeholder={t("form.ingredient.caloriesPlaceholder")}
                        value={item.kcal}
                        onChange={(event) => setIngredient(index, { kcal: event.target.value })}
                      />
                      <span className="ui-field-suffix">kcal</span>
                    </div>
                  )}
                </li>
              ))}
              <li className="ui-row-item">
                <div className="ui-row">
                  <Button kind="text" icon="plus" onClick={() => set("ingredients", [...values.ingredients, emptyIngredient()])}>
                    {t("form.ingredient.add")}
                  </Button>
                </div>
              </li>
            </Section>
          )}

          <Section header={t("recipe.steps")} footer={errors.steps ?? t("form.steps.footer")} error={Boolean(errors.steps)}>
            <MultilineRow
              label={t("recipe.steps")}
              value={values.steps}
              onChange={(value) => set("steps", value)}
              placeholder={t("form.steps.placeholder")}
              minHeight={132}
            />
          </Section>

          {mode === "edit" && (
            <>
              <Section header={t("library.filter.allergens")} footer={t("form.allergens.footer")}>
                <li className="ui-row-item">
                  <div className="ui-row recipe-form-tags" role="group" aria-label={t("library.filter.allergens")}>
                    {allergenChoices.map((tag) => {
                      const on = values.allergens.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          className={`ui-chip ui-press${on ? " is-set" : ""}`}
                          aria-pressed={on}
                          onClick={() =>
                            set("allergens", on ? values.allergens.filter((item) => item !== tag) : [...values.allergens, tag])
                          }
                        >
                          {on && <Icon name="check" size={13} />}
                          {allergenLabel(tag, t.language)}
                        </button>
                      );
                    })}
                  </div>
                </li>
              </Section>

              <Section header={t("form.kidJobs")} footer={t("form.kidJobs.footer")}>
                <MultilineRow
                  label={t("form.kidJobs")}
                  value={values.stepJobs}
                  onChange={(value) => set("stepJobs", value)}
                  placeholder={t("form.kidJobs.placeholder")}
                />
              </Section>

              <Section
                header={t("videos.title")}
                footer={linkError || t("form.links.footer")}
                error={Boolean(linkError)}
              >
                {values.links.map((link) => (
                  <li className="ui-row-item" key={link}>
                    <div className="ui-field-row">
                      <a className="recipe-form-link" href={link} target="_blank" rel="noreferrer">
                        {link.replace(/^https?:\/\/(www\.)?/, "")}
                      </a>
                      <button
                        type="button"
                        className="recipe-form-icon is-remove ui-press"
                        aria-label={t("form.links.remove", { link })}
                        onClick={() => set("links", values.links.filter((item) => item !== link))}
                      >
                        <Icon name="minus-circle" size={22} />
                      </button>
                    </div>
                  </li>
                ))}
                <li className="ui-row-item">
                  <div className={`ui-field-row${linkError ? " is-error" : ""}`}>
                    <input
                      type="url"
                      inputMode="url"
                      aria-label={t("form.links.add")}
                      placeholder={t("form.links.add")}
                      enterKeyHint="done"
                      value={newLink}
                      onChange={(event) => {
                        setNewLink(event.target.value);
                        setLinkError("");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addLink();
                        }
                      }}
                    />
                    <Button kind="text" main onClick={addLink}>
                      {t("ingredient.add")}
                    </Button>
                  </div>
                </li>
              </Section>
            </>
          )}
        </div>
      </Sheet>

      {confirmDiscard && (
        <Alert
          title={t("form.discard.title")}
          message={t("form.discard.message")}
          onDismiss={() => setConfirmDiscard(false)}
          actions={[
            { label: t("form.discard.keep"), kind: "gray", onClick: () => setConfirmDiscard(false) },
            { label: t("form.discard.action"), kind: "danger", onClick: onClose },
          ]}
        />
      )}
    </>
  );
}
