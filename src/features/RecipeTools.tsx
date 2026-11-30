import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import { apiFetch, type ClassSummary } from "../lib/api";
import { formatQuantity } from "../lib/recipe";
import { Button, Icon, ProgressBar, Row, Section, Sheet, ToolbarButton, useModal } from "../ui";

type Visibility = "private" | "class" | "public";

const VISIBILITY_OPTIONS: ReadonlyArray<readonly [Visibility, string, string]> = [
  ["private", "Private", "Only you."],
  ["class", "Class only", "Approved families in the classes you choose."],
  ["public", "Public", "Anyone, including people without an account. Your child's name and class are never shown."],
];

/** Who can see a recipe: private, chosen classes, or public. */
export function VisibilitySheet({
  recipeId,
  visibility,
  classIds,
  token,
  onClose,
  onSaved,
}: {
  recipeId: string;
  visibility: Visibility;
  classIds: string[];
  token: string | null;
  onClose: () => void;
  onSaved: (visibility: Visibility, classIds: string[]) => void;
}) {
  const [next, setNext] = useState(visibility);
  const [selected, setSelected] = useState<string[]>(classIds);
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ classes: ClassSummary[] }>("/api/classes", { token })
      .then((data) => setClasses(data.classes.filter((item) => item.status === "approved")))
      .catch(() => setClasses([]));
  }, [token]);

  async function save() {
    if (busy) return;
    if (next === "class" && selected.length === 0) {
      setError("Choose at least one class.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/api/recipes/${recipeId}/visibility`, {
        method: "PUT",
        token,
        body: JSON.stringify({ visibility: next, classIds: next === "class" ? selected : [] }),
      });
      onSaved(next, next === "class" ? selected : []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change who can see it.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Visibility" detent="large" grouped onClose={onClose} onConfirm={() => void save()} confirmLabel="Save" busy={busy}>
      <Section
        header="Who can see this recipe?"
        footer={error && next !== "class" ? error : "Only you can change this. Class admins can hide a post but can't publish your recipe."}
        error={Boolean(error) && next !== "class"}
      >
        {VISIBILITY_OPTIONS.map(([value, label, description]) => (
          <Row
            key={value}
            title={label}
            subtitle={description}
            onClick={() => {
              setNext(value);
              setError("");
            }}
            trailing={next === value ? <Icon name="check" size={20} className="ui-check" /> : undefined}
          />
        ))}
      </Section>
      {next === "class" && (
        <Section header="Classes" footer={error || undefined} error={Boolean(error)}>
          {classes === null ? (
            <Row title="Loading your classes…" />
          ) : classes.length === 0 ? (
            <Row title="Join a class first." />
          ) : (
            classes.map((item) => {
              const on = selected.includes(item.id);
              return (
                <Row
                  key={item.id}
                  title={item.name}
                  onClick={() => {
                    setSelected((current) => (on ? current.filter((id) => id !== item.id) : [...current, item.id]));
                    setError("");
                  }}
                  trailing={on ? <Icon name="check" size={20} className="ui-check" /> : undefined}
                />
              );
            })
          )}
        </Section>
      )}
    </Sheet>
  );
}

type CookIngredient = { amount: number | null; unit: string; name: string };

/** Keeps the screen on while cooking; re-acquired when the page becomes visible again. */
function useWakeLock() {
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } };
    if (!nav.wakeLock) return;
    let lock: { release: () => Promise<void> } | null = null;
    let active = true;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      nav.wakeLock
        ?.request("screen")
        .then((next) => {
          if (active) lock = next;
          else void next.release();
        })
        .catch(() => undefined);
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

/** Cook mode (DESIGN.md 4.3): one step at a time, full screen, screen kept awake. */
export function CookModeOverlay({
  title,
  ingredients,
  steps,
  stepJobs = [],
  scale = 1,
  servings,
  onClose,
}: {
  title: string;
  ingredients: CookIngredient[];
  steps: string[];
  stepJobs?: string[];
  /** Servings chosen on the recipe divided by its base servings. */
  scale?: number;
  servings?: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [showIngredients, setShowIngredients] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const touch = useRef<{ x: number; y: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useModal(ref, () => closeRef.current());
  useWakeLock();

  const last = Math.max(0, steps.length - 1);
  const go = (delta: number) => setStep((current) => Math.min(last, Math.max(0, current + delta)));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (showIngredients) return;
      if (event.key === "ArrowRight") go(1);
      else if (event.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const onTouchStart = (event: ReactTouchEvent) => {
    const t = event.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (event: ReactTouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  };

  return (
    <div ref={ref} className="cook-mode ui-root" role="dialog" aria-modal="true" aria-label={`Cook mode: ${title}`}>
      <div className="cook-mode-bar">
        <ToolbarButton icon="x" label="Close cook mode" onClick={onClose} />
        <h2 aria-live="polite">
          Step {Math.min(step + 1, steps.length)} of {steps.length}
        </h2>
        <ToolbarButton icon="list" label="Ingredients" onClick={() => setShowIngredients(true)} />
      </div>

      <div className="cook-mode-body" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <p className="cook-mode-title">{title}</p>
        <p className="cook-mode-step">{steps[step]}</p>
        {stepJobs[step] && <p className="cook-mode-job">Kid job: {stepJobs[step]}</p>}
      </div>

      <div className="cook-mode-foot">
        <ProgressBar value={steps.length ? ((step + 1) / steps.length) * 100 : 0} label="Steps done" />
        <div className="cook-mode-buttons">
          <Button kind="gray" block disabled={step === 0} onClick={() => go(-1)}>
            Back
          </Button>
          {step < last ? (
            <Button block onClick={() => go(1)}>
              Next
            </Button>
          ) : (
            <Button block onClick={onClose}>
              Done
            </Button>
          )}
        </div>
      </div>

      {showIngredients && (
        <Sheet title="Ingredients" detent="medium" grouped onClose={() => setShowIngredients(false)}>
          <Section footer={servings ? `For ${servings} ${servings === 1 ? "serving" : "servings"}. Tap to tick off.` : "Tap to tick off."}>
            {ingredients.map((item, index) => {
              const on = checked.has(index);
              const amount = item.amount != null ? formatQuantity(item.amount * scale) : "";
              return (
                <Row
                  key={index}
                  title={<span className={on ? "cook-mode-done" : undefined}>{[amount, item.unit, item.name].filter(Boolean).join(" ")}</span>}
                  leading={<Icon name={on ? "check-circle" : "circle"} size={22} className={on ? "ui-check" : "cook-mode-tick"} />}
                  onClick={() =>
                    setChecked((current) => {
                      const next = new Set(current);
                      if (next.has(index)) next.delete(index);
                      else next.add(index);
                      return next;
                    })
                  }
                />
              );
            })}
          </Section>
        </Sheet>
      )}
    </div>
  );
}
