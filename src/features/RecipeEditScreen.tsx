import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  ActionBar,
  Alert,
  Button,
  Icon,
  LargeTitleBreadcrumb,
  Menu,
  MultilineRow,
  PickerRow,
  Row,
  Section,
  Stepper,
  TextRow,
  Thumb,
} from "../ui";
import {
  changedLists,
  emptyIngredient,
  emptyStep,
  MAX_INGREDIENTS,
  MAX_STEPS,
  moveItem,
  parseSourceLink,
  validateRecipeForm,
  type IngredientDraft,
  type RecipeFormErrors,
  type RecipeFormPayload,
  type RecipeFormValues,
  type StepDraft,
} from "../lib/recipeForm";
import { useT } from "../lib/i18n";
import { shortenUrl } from "../lib/recipe";
import { allergenLabel, mealLabel, unitLabel } from "../lib/tags";
import { normalizeUnit } from "../units";

export const RECIPE_CATEGORIES = ["Breakfast", "Lunch", "Dinner", "Dessert", "Snack", "Other"];

/** The unit picker's choices (DESIGN.md 4.6); "" is "—", no unit. A row's own other unit is kept too. */
export const EDIT_UNITS = ["g", "kg", "ml", "l", "tsp", "tbsp", "cup", "oz", "lb", "pinch", "piece", ""];

export type RecipeImageChange = { file: File | null; removed: boolean };

/** What Save sends: the form's payload, and for Edit whether the ingredient and step lists changed. */
export type RecipeEditSave = RecipeFormPayload & { ingredientsChanged: boolean; stepsChanged: boolean };

/**
 * Asks before leaving with unsaved changes (alert, DESIGN.md 3.10), then runs `then`. App calls it for
 * back, the breadcrumb, the sidebar and the list column, so every way out of the screen asks.
 */
export type EditLeave = (then: () => void) => void;

/**
 * Edit recipe and New recipe (DESIGN.md 4.6): a flat pushed screen, "Recipe › Edit" or "Add › New recipe",
 * with the action bar (‹ Recipe, Save) and no tab bar. Ingredients, steps and links each have a red
 * remove button per row, an Add row at the end and, for ingredients and steps, a handle to drag.
 * `onSave` returns an error message to show at the top, or null when saved.
 */
export function RecipeEditScreen({
  mode,
  initial,
  source,
  imageUrl,
  linkAdders,
  allergenOptions,
  parentLabel,
  parentHref,
  leaveRef,
  onSave,
  onClose,
  onLinkRejected,
  hidden = false,
}: {
  mode: "manual" | "edit";
  initial: RecipeFormValues;
  /** New recipe: the post that failed, attached as the recipe's source. */
  source?: { url: string; label: string; thumbnailUrl: string | null };
  /** Edit: the recipe's current photo. */
  imageUrl?: string | null;
  /** Edit: who added each saved link, for "Added by {name}" (4.2.1). */
  linkAdders?: Record<string, string>;
  allergenOptions: string[];
  /** "Recipe" or "Add": the breadcrumb and the action bar's back. */
  parentLabel: string;
  parentHref: string;
  leaveRef: MutableRefObject<EditLeave | null>;
  onSave: (payload: RecipeEditSave, image: RecipeImageChange) => Promise<string | null>;
  onClose: () => void;
  /** A pasted link Add a link turned down, as typed. */
  onLinkRejected?: (link: string) => void;
  /** Out of sight, keeping what was typed, while the person signs in again (DESIGN.md 4.7.1). */
  hidden?: boolean;
}) {
  const t = useT();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<RecipeFormErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageRemoved, setImageRemoved] = useState(false);
  const [addingLink, setAddingLink] = useState(false);
  const [newLink, setNewLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [kidJobsText, setKidJobsText] = useState(() => jobsText(initial.steps));
  const [announcement, setAnnouncement] = useState("");
  /** The field to focus once a new or moved row is on the page. */
  const focusNext = useRef<string | null>(null);

  const dirty = useMemo(
    () => JSON.stringify(values) !== JSON.stringify(initial) || Boolean(imageFile) || imageRemoved,
    [values, initial, imageFile, imageRemoved],
  );
  const canSave = dirty && Boolean(values.title.trim()) && !saving;
  const allergenChoices = useMemo(
    () => [...allergenOptions, ...initial.allergens.filter((tag) => !allergenOptions.includes(tag))],
    [allergenOptions, initial.allergens],
  );

  // Every way out asks first when something changed (App calls this for back, the sidebar and the list).
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const savingRef = useRef(saving);
  savingRef.current = saving;
  useEffect(() => {
    leaveRef.current = (then) => {
      if (savingRef.current) return;
      if (dirtyRef.current) setPendingLeave(() => then);
      else then();
    };
    return () => {
      leaveRef.current = null;
    };
  }, [leaveRef]);
  const leave = () => leaveRef.current?.(onClose);

  useEffect(() => {
    if (!focusNext.current) return;
    const field = document.querySelector<HTMLElement>(`[data-focus="${focusNext.current}"]`);
    focusNext.current = null;
    field?.focus();
  });

  const set = <K extends keyof RecipeFormValues>(key: K, value: RecipeFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  /* ---------- Ingredients ---------- */
  const setIngredients = (next: IngredientDraft[]) => set("ingredients", next);
  const patchIngredient = (key: string, patch: Partial<IngredientDraft>) =>
    setIngredients(values.ingredients.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  function addIngredient(after?: string) {
    if (values.ingredients.length >= MAX_INGREDIENTS) return;
    const row = emptyIngredient();
    const index = after ? values.ingredients.findIndex((item) => item.key === after) + 1 : values.ingredients.length;
    const next = [...values.ingredients];
    next.splice(index, 0, row);
    setIngredients(next);
    focusNext.current = `${row.key}:amount`;
  }
  function removeIngredient(key: string) {
    const index = values.ingredients.findIndex((item) => item.key === key);
    const next = values.ingredients.filter((item) => item.key !== key);
    setIngredients(next);
    focusNext.current = next[index] ? `${next[index].key}:remove` : "ingredients:add";
  }

  /* ---------- Steps (each carries its kid job) ---------- */
  function setSteps(next: StepDraft[]) {
    set("steps", next);
    setKidJobsText(jobsText(next));
  }
  function addStep() {
    if (values.steps.length >= MAX_STEPS) return;
    const row = emptyStep();
    setSteps([...values.steps, row]);
    focusNext.current = `${row.key}:text`;
  }
  function removeStep(key: string) {
    const index = values.steps.findIndex((step) => step.key === key);
    const next = values.steps.filter((step) => step.key !== key);
    setSteps(next);
    focusNext.current = next[index] ? `${next[index].key}:remove` : "steps:add";
  }
  function changeKidJobs(text: string) {
    setKidJobsText(text);
    const lines = text.split("\n");
    set(
      "steps",
      values.steps.map((step, index) => ({ ...step, job: (lines[index] ?? "").trim() })),
    );
  }

  /* ---------- Links ---------- */
  function addLink() {
    const parsed = parseSourceLink(newLink);
    if ("error" in parsed) {
      setLinkError(parsed.error);
      onLinkRejected?.(newLink);
      return;
    }
    if (values.links.includes(parsed.url)) {
      setLinkError(t("form.link.duplicate"));
      return;
    }
    setLinkError("");
    set("links", [...values.links, parsed.url]);
    setNewLink("");
    setAddingLink(false);
    focusNext.current = "links:add";
  }
  function cancelLink() {
    setNewLink("");
    setLinkError("");
    setAddingLink(false);
    focusNext.current = "links:add";
  }

  const ingredientReorder = useReorder(values.ingredients, setIngredients, (index, count) =>
    setAnnouncement(t("form.reorder.moved", { n: index + 1, count })),
  );
  const stepReorder = useReorder(values.steps, setSteps, (index, count) =>
    setAnnouncement(t("form.reorder.moved", { n: index + 1, count })),
  );

  async function submit() {
    if (!canSave) return;
    const result = validateRecipeForm(values, mode);
    setErrors(result.errors);
    setSubmitError("");
    if (!result.payload) return;
    setSaving(true);
    const lists = changedLists(initial, values);
    const error = await onSave(
      { ...result.payload, ingredientsChanged: lists.ingredients, stepsChanged: lists.steps },
      { file: imageFile, removed: imageRemoved },
    );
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

  const shownImage = imagePreview ?? (imageRemoved ? null : (imageUrl ?? null));
  const ingredientName = (item: IngredientDraft, index: number) =>
    item.name.trim() || t("form.ingredient.unnamed", { n: index + 1 });

  return (
    <div className="recipe-edit ui-root" hidden={hidden}>
      <LargeTitleBreadcrumb
        parent={parentLabel}
        parentHref={parentHref}
        onParent={leave}
        current={mode === "manual" ? t("form.new") : t("form.edit")}
      />
      <p className="ui-sr" aria-live="polite">
        {announcement}
      </p>

      {submitError && (
        <p className="ui-section-footer is-error recipe-edit-error" role="alert">
          {submitError}
        </p>
      )}

      {mode === "manual" && source && (
        <Section header={t("form.source")} footer={t("form.source.footer")}>
          <Row
            leading={<Thumb src={source.thumbnailUrl} size={56} />}
            title={
              <a className="recipe-edit-source" href={source.url} target="_blank" rel="noreferrer">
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
        <li className="ui-row-item">
          <div className="ui-field-row">
            <span className="ui-field-label">{t("form.servings")}</span>
            <span className="recipe-edit-value">{values.servings ?? "–"}</span>
            <Stepper
              label={t("recipe.servingsLabel")}
              value={values.servings ?? 0}
              min={0}
              max={1000}
              onChange={(value) => set("servings", value <= 0 ? null : value)}
            />
          </div>
        </li>
        <TextRow
          label={t("form.prepShort")}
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
            <div className="ui-row recipe-edit-photo">
              <Thumb src={shownImage} size={60} />
              <span className="recipe-edit-spacer" />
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

      <ListSection
        header={t("recipe.ingredients")}
        footer={errors.ingredients ?? t("form.ingredients.footer")}
        error={Boolean(errors.ingredients)}
        listRef={ingredientReorder.listRef}
      >
          {values.ingredients.map((item, index) => (
            <li
              className={`ui-row-item recipe-edit-item${ingredientReorder.dragKey === item.key ? " is-dragging" : ""}`}
              key={item.key}
              data-row-key={item.key}
            >
              <div className="ui-row recipe-edit-row">
                <RemoveButton
                  label={t("form.ingredient.removeNamed", { name: ingredientName(item, index) })}
                  focusId={`${item.key}:remove`}
                  onClick={() => removeIngredient(item.key)}
                />
                <input
                  className="recipe-edit-cell recipe-edit-amount"
                  aria-label={t("form.ingredient.amount", { n: index + 1 })}
                  inputMode="decimal"
                  placeholder={t("form.ingredient.qty")}
                  data-focus={`${item.key}:amount`}
                  value={item.amount}
                  onChange={(event) => patchIngredient(item.key, { amount: event.target.value })}
                />
                <UnitCell
                  label={t("form.ingredient.unit", { n: index + 1 })}
                  value={item.unit}
                  onChange={(unit) => patchIngredient(item.key, { unit })}
                />
                <input
                  className="recipe-edit-name"
                  aria-label={t("form.ingredient.name", { n: index + 1 })}
                  placeholder={t("form.ingredient.placeholder")}
                  maxLength={250}
                  enterKeyHint="next"
                  data-focus={`${item.key}:name`}
                  value={item.name}
                  onChange={(event) => patchIngredient(item.key, { name: event.target.value })}
                  onKeyDown={(event) => {
                    // Return adds the next ingredient (DESIGN.md 4.6).
                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    addIngredient(item.key);
                  }}
                />
                <Grip
                  label={t("form.ingredient.reorder", { name: ingredientName(item, index) })}
                  hint={t("form.reorder.hint")}
                  {...ingredientReorder.handleProps(item.key)}
                />
              </div>
            </li>
          ))}
          <AddRow
            label={t("form.ingredient.add")}
            focusId="ingredients:add"
            disabled={values.ingredients.length >= MAX_INGREDIENTS}
            onClick={() => addIngredient()}
          />
      </ListSection>

      <ListSection header={t("recipe.steps")} footer={errors.steps} error={Boolean(errors.steps)} listRef={stepReorder.listRef}>
          {values.steps.map((step, index) => (
            <li
              className={`ui-row-item recipe-edit-item${stepReorder.dragKey === step.key ? " is-dragging" : ""}`}
              key={step.key}
              data-row-key={step.key}
            >
              <div className="ui-row recipe-edit-row is-step">
                <RemoveButton
                  label={t("form.step.remove", { n: index + 1 })}
                  focusId={`${step.key}:remove`}
                  onClick={() => removeStep(step.key)}
                />
                <span className="recipe-step-num recipe-edit-step-num" aria-hidden="true">
                  {index + 1}
                </span>
                <StepField
                  label={t("form.step.label", { n: index + 1 })}
                  placeholder={t("form.step.placeholder")}
                  focusId={`${step.key}:text`}
                  value={step.text}
                  onChange={(text) => set("steps", values.steps.map((item) => (item.key === step.key ? { ...item, text } : item)))}
                />
                <Grip
                  label={t("form.step.reorder", { n: index + 1 })}
                  hint={t("form.reorder.hint")}
                  {...stepReorder.handleProps(step.key)}
                />
              </div>
            </li>
          ))}
          <AddRow
            label={t("form.step.add")}
            focusId="steps:add"
            disabled={values.steps.length >= MAX_STEPS}
            onClick={addStep}
          />
      </ListSection>

      {mode === "edit" && (
        <>
          <Section header={t("library.filter.allergens")} footer={t("form.allergens.footer")}>
            <li className="ui-row-item">
              <div className="ui-row recipe-edit-tags" role="group" aria-label={t("library.filter.allergens")}>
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
              value={kidJobsText}
              onChange={changeKidJobs}
              placeholder={t("form.kidJobs.placeholder")}
            />
          </Section>

          <Section header={t("videos.title")} footer={linkError || t("form.links.footer")} error={Boolean(linkError)}>
            {values.links.map((link) => {
              const label = shortenUrl(link);
              const adder = linkAdders?.[link];
              return (
                <li className="ui-row-item" key={link}>
                  <div className="ui-row recipe-edit-row">
                    <RemoveButton
                      label={t("form.links.remove", { link: label })}
                      focusId={`link:${link}:remove`}
                      onClick={() => {
                        set("links", values.links.filter((item) => item !== link));
                        focusNext.current = "links:add";
                      }}
                    />
                    <span className="recipe-edit-link">
                      <a href={link} target="_blank" rel="noreferrer">
                        {label}
                      </a>
                      <span className="recipe-edit-link-by">
                        {adder ? t("videos.addedBy", { name: adder }) : t("form.links.addedByYou")}
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
            {addingLink ? (
              <li className="ui-row-item">
                <div className={`ui-row recipe-edit-row${linkError ? " is-error" : ""}`}>
                  <span className="recipe-edit-add-icon" aria-hidden="true">
                    <CircleIcon kind="add" />
                  </span>
                  <input
                    className="recipe-edit-name"
                    type="url"
                    inputMode="url"
                    aria-label={t("form.links.add")}
                    placeholder={t("form.links.placeholder")}
                    enterKeyHint="done"
                    data-focus="links:input"
                    value={newLink}
                    onChange={(event) => {
                      setNewLink(event.target.value);
                      setLinkError("");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addLink();
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        cancelLink();
                      }
                    }}
                  />
                  <Button kind="text" main onClick={addLink}>
                    {t("ingredient.add")}
                  </Button>
                </div>
              </li>
            ) : (
              <AddRow
                label={t("form.links.add")}
                focusId="links:add"
                onClick={() => {
                  setAddingLink(true);
                  focusNext.current = "links:input";
                }}
              />
            )}
          </Section>
        </>
      )}

      <ActionBar onBack={leave} backLabel={parentLabel}>
        <span className="recipe-edit-save">
          <Button busy={saving} disabled={!canSave} onClick={() => void submit()}>
            {mode === "manual" ? t("form.create") : t("common.save")}
          </Button>
        </span>
      </ActionBar>

      {pendingLeave && (
        <Alert
          title={t("form.discard.title")}
          message={t("form.discard.message")}
          onDismiss={() => setPendingLeave(null)}
          actions={[
            { label: t("form.discard.keep"), kind: "gray", onClick: () => setPendingLeave(null) },
            {
              label: t("form.discard.action"),
              kind: "danger",
              onClick: () => {
                const then = pendingLeave;
                setPendingLeave(null);
                then();
              },
            },
          ]}
        />
      )}
    </div>
  );
}

/** The kid jobs, one line per step, without trailing empty lines. */
function jobsText(steps: StepDraft[]) {
  return steps
    .map((step) => step.job)
    .join("\n")
    .replace(/\n+$/, "");
}

/** A group whose rows reorder: the same section as Section (3.4), with the list measured while dragging. */
function ListSection({
  header,
  footer,
  error = false,
  listRef,
  children,
}: {
  header: string;
  footer?: string;
  error?: boolean;
  listRef: MutableRefObject<HTMLUListElement | null>;
  children: ReactNode;
}) {
  return (
    <section className="ui-section">
      <h2 className="ui-section-header">{header}</h2>
      <ul className="ui-group recipe-edit-list" ref={listRef}>
        {children}
      </ul>
      {footer && <p className={`ui-section-footer${error ? " is-error" : ""}`}>{footer}</p>}
    </section>
  );
}

/** Red minus or green plus in a filled circle, 22 (DESIGN.md 4.6). */
function CircleIcon({ kind }: { kind: "remove" | "add" }) {
  return (
    <svg className={`recipe-edit-circle is-${kind}`} viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d={kind === "add" ? "M8 12h8M12 8v8" : "M8 12h8"} />
    </svg>
  );
}

function RemoveButton({ label, focusId, onClick }: { label: string; focusId: string; onClick: () => void }) {
  return (
    <button type="button" className="recipe-edit-remove ui-press" aria-label={label} data-focus={focusId} onClick={onClick}>
      <CircleIcon kind="remove" />
    </button>
  );
}

function AddRow({
  label,
  focusId,
  disabled = false,
  onClick,
}: {
  label: string;
  focusId: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <li className="ui-row-item">
      <button type="button" className="ui-row recipe-edit-row recipe-edit-add ui-press" data-focus={focusId} disabled={disabled} onClick={onClick}>
        <span className="recipe-edit-add-icon">
          <CircleIcon kind="add" />
        </span>
        <span>{label}</span>
      </button>
    </li>
  );
}

/** The 72-wide unit cell: a menu of units, labelled in the reader's language ("c. chá" in Portuguese). */
function UnitCell({ label, value, onChange }: { label: string; value: string; onChange: (unit: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  // An imported unit the list already has under another spelling ("units" is "piece") is that entry,
  // not a second one with the same name; picking it again keeps the recipe's own spelling.
  const listed = EDIT_UNITS.find((unit) => (unit ? normalizeUnit(unit) === normalizeUnit(value) : !value));
  const options = listed !== undefined ? EDIT_UNITS : [value, ...EDIT_UNITS];
  const current = listed ?? value;
  const name = (unit: string) => (unit ? unitLabel(unit, null, t.language) : t("form.ingredient.noUnit"));
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="recipe-edit-cell recipe-edit-unit ui-press"
        aria-label={`${label}: ${name(value)}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{name(value)}</span>
        <Icon name="chevrons-up-down" size={13} />
      </button>
      {open && ref.current && (
        <Menu
          anchor={ref.current}
          label={label}
          items={options.map((unit) => ({ value: unit, label: name(unit), checked: unit === current }))}
          onSelect={(unit) => onChange(unit === current ? value : unit)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** A step's text: a plain field that grows with its text. */
function StepField({
  label,
  placeholder,
  focusId,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  focusId: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="recipe-edit-step"
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      maxLength={1500}
      data-focus={focusId}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

type HandleProps = {
  focusId: string;
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
};

/** ≡ at the trailing edge: drag to reorder, or focus it and use the arrow keys. */
function Grip({ label, hint, ...props }: { label: string; hint: string } & HandleProps) {
  const { focusId, ...handlers } = props;
  return (
    <button type="button" className="recipe-edit-grip" aria-label={label} title={hint} data-focus={focusId} {...handlers}>
      <Icon name="grip" size={20} />
    </button>
  );
}

/**
 * Drag to reorder: the row follows the finger, and the list reorders as it passes the middle of the
 * next row. Arrow keys on the handle move it one place at a time.
 */
function useReorder<T extends { key: string }>(
  items: T[],
  setItems: (next: T[]) => void,
  announce: (index: number, count: number) => void,
) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const drag = useRef<{ key: string; grabY: number; y: number } | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const rowOf = (key: string) => listRef.current?.querySelector<HTMLElement>(`:scope > [data-row-key="${CSS.escape(key)}"]`) ?? null;
  const rows = () => [...(listRef.current?.querySelectorAll<HTMLElement>(":scope > [data-row-key]") ?? [])];

  // Keeps the dragged row under the finger after every reorder.
  useLayoutEffect(() => {
    const current = drag.current;
    if (!current) return;
    const row = rowOf(current.key);
    if (row) row.style.transform = `translateY(${current.y - current.grabY - row.offsetTop}px)`;
  });

  function onPointerDown(key: string, event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !listRef.current) return;
    const row = rowOf(key);
    if (!row) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const top = listRef.current.getBoundingClientRect().top;
    const y = event.clientY - top;
    drag.current = { key, grabY: y - row.offsetTop, y };
    setDragKey(key);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || !listRef.current) return;
    current.y = event.clientY - listRef.current.getBoundingClientRect().top;
    const list = itemsRef.current;
    const from = list.findIndex((item) => item.key === current.key);
    const row = rowOf(current.key);
    if (from < 0 || !row) return;
    const center = current.y - current.grabY + row.offsetHeight / 2;
    // The new place: after every other row whose middle is above the dragged row's middle.
    const to = rows().filter((other) => other !== row && other.offsetTop + other.offsetHeight / 2 < center).length;
    if (to !== from) setItems(moveItem(list, from, to));
    else row.style.transform = `translateY(${current.y - current.grabY - row.offsetTop}px)`;
  }

  function onPointerUp() {
    const current = drag.current;
    if (!current) return;
    const row = rowOf(current.key);
    if (row) row.style.transform = "";
    drag.current = null;
    setDragKey(null);
    const index = itemsRef.current.findIndex((item) => item.key === current.key);
    if (index >= 0) announce(index, itemsRef.current.length);
  }

  function onKeyDown(key: string, event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const list = itemsRef.current;
    const from = list.findIndex((item) => item.key === key);
    const to = event.key === "ArrowUp" ? from - 1 : from + 1;
    if (from < 0 || to < 0 || to >= list.length) return;
    setItems(moveItem(list, from, to));
    announce(to, list.length);
    // Moving the row can take focus off its handle; put it back.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(`${key}:grip`)}"]`)?.focus());
  }

  return {
    listRef,
    dragKey,
    handleProps: (key: string): HandleProps => ({
      focusId: `${key}:grip`,
      onPointerDown: (event) => onPointerDown(key, event),
      onPointerMove,
      onPointerUp,
      onKeyDown: (event) => onKeyDown(key, event),
    }),
  };
}

