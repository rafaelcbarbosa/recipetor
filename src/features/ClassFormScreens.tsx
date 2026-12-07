import { useState, type FormEvent, type ReactNode } from "react";
import { ApiError, apiFetch, type ClassSummary } from "../lib/api";
import { Button, EmptyState, FieldBox, LargeTitleBreadcrumb, MultilineRow, Section, SwitchRow } from "../ui";
import { notifyClassesChanged } from "./ClassesScreen";
import { t as translate, useT } from "../lib/i18n";

const MAX_CHILDREN = 5;

/** The server's join errors, said the way this page needs them; `children` when it's about the names. */
function joinError(err: unknown): { message: string; children: boolean } {
  const original = err instanceof ApiError ? err.original : "";
  if (original === "Not found.") return { message: translate("classForm.join.noClass"), children: false };
  if (original === "This Cook-Along is closed.") return { message: translate("classForm.join.closed"), children: false };
  return {
    message: err instanceof Error ? err.message : translate("classForm.join.failed"),
    children: original.startsWith("Add at least one child"),
  };
}

/** "Classes › Join": the Large Title is a breadcrumb back to the class list (DESIGN.md 4.10). */
function FormTitle({ current, onBack }: { current: string; onBack: () => void }) {
  const t = useT();
  return <LargeTitleBreadcrumb parent={t("tab.classes")} parentHref="/classes" onParent={onBack} current={current} />;
}

/** Signed out, a cold link to either form shows the Classes gate (DESIGN.md 4.10). */
function SignInGate({ title, onBack, onNeedAuth }: { title: string; onBack: () => void; onNeedAuth: () => void }) {
  const t = useT();
  return (
    <div className="class-form ui-root">
      <FormTitle current={title} onBack={onBack} />
      <EmptyState
        icon="users"
        title={t("classes.gate.title")}
        message={t("classes.gate.message")}
        actions={
          <Button block onClick={onNeedAuth}>
            {t("account.signIn")}
          </Button>
        }
      />
    </div>
  );
}

/** The Filled button 24 below the form, with its Footnote (DESIGN.md 4.10). */
function FormAction({ label, busy, note }: { label: string; busy: boolean; note: ReactNode }) {
  return (
    <div className="class-form-action">
      <Button type="submit" block busy={busy}>
        {label}
      </Button>
      <p className="class-form-note">{note}</p>
    </div>
  );
}

/**
 * Classes › Join (DESIGN.md 4.10): a flat screen at the Classes level, with the tab bar, for the class
 * code and the children's names. An open class opens right away; one that needs approval waits in Classes.
 */
export function JoinClassScreen({
  token,
  onBack,
  onNeedAuth,
  onJoined,
}: {
  token: string | null;
  /** Back to the class list (the breadcrumb). */
  onBack: () => void;
  onNeedAuth: () => void;
  /** The class to open: joined right away. Null: waiting for approval, back to the list. */
  onJoined: (classId: string | null) => void;
}) {
  const t = useT();
  const [code, setCode] = useState("");
  const [names, setNames] = useState<string[]>([""]);
  const [codeError, setCodeError] = useState("");
  const [namesError, setNamesError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!token) return <SignInGate title={t("screen.classJoin")} onBack={onBack} onNeedAuth={onNeedAuth} />;

  async function join(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmedCode = code.trim();
    const children = names.map((name) => name.trim()).filter(Boolean);
    const missingCode = trimmedCode ? "" : t("classForm.join.noCode");
    const missingName = children.length ? "" : t("classForm.join.noName");
    setCodeError(missingCode);
    setNamesError(missingName);
    if (missingCode || missingName) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ pending: boolean; class: ClassSummary }>("/api/classes/join", {
        method: "POST",
        token,
        body: JSON.stringify({ code: trimmedCode, children }),
      });
      notifyClassesChanged();
      onJoined(data.pending ? null : data.class.id);
    } catch (err) {
      const { message, children: aboutNames } = joinError(err);
      if (aboutNames) setNamesError(message);
      else setCodeError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="class-form ui-root">
      <FormTitle current={t("screen.classJoin")} onBack={onBack} />
      <form onSubmit={(event) => void join(event)} noValidate>
        <div className="class-form-box">
          <FieldBox
            icon="hash"
            label={t("classForm.join.code")}
            placeholder={t("classForm.join.code")}
            className="class-code-box"
            value={code}
            onChange={(value) => {
              setCode(value.toUpperCase());
              setCodeError("");
            }}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            maxLength={20}
            required
            error={Boolean(codeError)}
          />
          <p className={`ui-section-footer${codeError ? " is-error" : ""}`} role={codeError ? "alert" : undefined}>
            {codeError || t("classForm.join.codeFooter")}
          </p>
        </div>

        <div className="class-form-box">
          <h2 className="ui-section-header">{t("classForm.join.whosCooking")}</h2>
          <div className="class-form-children">
            {names.map((name, index) => (
              <FieldBox
                key={index}
                icon="user"
                label={index === 0 ? t("classForm.join.child") : t("classForm.join.childN", { n: index + 1 })}
                placeholder={t("classForm.join.child")}
                value={name}
                onChange={(value) => {
                  setNames((current) => current.map((item, i) => (i === index ? value : item)));
                  setNamesError("");
                }}
                autoCapitalize="words"
                maxLength={60}
                enterKeyHint={index === names.length - 1 ? "go" : "next"}
                required={index === 0}
                error={Boolean(namesError) && index === 0 && !name.trim()}
              />
            ))}
          </div>
          {names.length < MAX_CHILDREN && (
            <div className="class-form-add-child">
              <Button kind="text" icon="plus" onClick={() => setNames((current) => [...current, ""])}>
                {t("classForm.join.addChild")}
              </Button>
            </div>
          )}
          <p className={`ui-section-footer${namesError ? " is-error" : ""}`} role={namesError ? "alert" : undefined}>
            {namesError || t("classForm.join.childFooter")}
          </p>
        </div>

        <FormAction label={t("screen.classJoin")} busy={busy} note={t("classForm.join.note")} />
      </form>
    </div>
  );
}

/** Classes › Create (DESIGN.md 4.10): a flat screen at the Classes level; the new class opens after. */
export function CreateClassScreen({
  token,
  onBack,
  onNeedAuth,
  onCreated,
}: {
  token: string | null;
  /** Back to the class list (the breadcrumb). */
  onBack: () => void;
  onNeedAuth: () => void;
  onCreated: (classId: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [approve, setApprove] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!token) return <SignInGate title={t("screen.classNew")} onBack={onBack} onNeedAuth={onNeedAuth} />;

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setError(t("classForm.create.noName"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await apiFetch<{ class: ClassSummary }>("/api/classes", {
        method: "POST",
        token,
        body: JSON.stringify({ name: name.trim(), description: description.trim(), joinMode: approve ? "approve" : "open" }),
      });
      notifyClassesChanged();
      onCreated(data.class.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("classForm.create.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="class-form ui-root">
      <FormTitle current={t("screen.classNew")} onBack={onBack} />
      <form onSubmit={(event) => void create(event)} noValidate>
        <div className="class-form-box">
          <FieldBox
            icon="users"
            label={t("classForm.create.name")}
            placeholder={t("classForm.create.name")}
            value={name}
            onChange={(value) => {
              setName(value);
              setError("");
            }}
            autoCapitalize="words"
            maxLength={80}
            enterKeyHint="next"
            required
            error={Boolean(error) && !name.trim()}
          />
          {error && (
            <p className="ui-section-footer is-error" role="alert">
              {error}
            </p>
          )}
          <div className="class-form-text">
            <Section>
              <MultilineRow
                label={t("classForm.create.description")}
                value={description}
                onChange={setDescription}
                placeholder={t("classForm.create.description")}
                maxLength={300}
              />
            </Section>
          </div>
        </div>

        <Section footer={t("classForm.create.approveFooter")}>
          <SwitchRow label={t("classForm.create.approve")} checked={approve} onChange={setApprove} />
        </Section>

        <FormAction label={t("classForm.create.submit")} busy={busy} note={t("classForm.create.note")} />
      </form>
    </div>
  );
}
