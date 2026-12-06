import { useState, type FormEvent, type ReactNode } from "react";
import { apiFetch, type ClassSummary } from "../lib/api";
import { Button, EmptyState, FieldBox, LargeTitleBreadcrumb, MultilineRow, Section, SwitchRow } from "../ui";
import { notifyClassesChanged } from "./ClassesScreen";

const MAX_CHILDREN = 5;

/** The server's join errors, said the way this page needs them. */
function joinErrorMessage(message: string) {
  if (message === "Not found.") return "That code doesn't match a class. Check it with the class admin.";
  if (message === "This Cook-Along is closed.") return "This class isn't taking new families right now.";
  return message;
}

/** "Classes › Join": the Large Title is a breadcrumb back to the class list (DESIGN.md 4.10). */
function FormTitle({ current, onBack }: { current: string; onBack: () => void }) {
  return <LargeTitleBreadcrumb parent="Classes" parentHref="/classes" onParent={onBack} current={current} />;
}

/** Signed out, a cold link to either form shows the Classes gate (DESIGN.md 4.10). */
function SignInGate({ title, onBack, onNeedAuth }: { title: string; onBack: () => void; onNeedAuth: () => void }) {
  return (
    <div className="class-form ui-root">
      <FormTitle current={title} onBack={onBack} />
      <EmptyState
        icon="users"
        title="Cook together"
        message="Join your kid's class or start one for your group."
        actions={
          <Button block onClick={onNeedAuth}>
            Sign in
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
  const [code, setCode] = useState("");
  const [names, setNames] = useState<string[]>([""]);
  const [codeError, setCodeError] = useState("");
  const [namesError, setNamesError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!token) return <SignInGate title="Join" onBack={onBack} onNeedAuth={onNeedAuth} />;

  async function join(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmedCode = code.trim();
    const children = names.map((name) => name.trim()).filter(Boolean);
    const missingCode = trimmedCode ? "" : "Enter the class code.";
    const missingName = children.length ? "" : "Enter your child's first name or nickname.";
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
      const message = joinErrorMessage(err instanceof Error ? err.message : "Couldn't join that class.");
      if (message.startsWith("Add at least one child")) setNamesError(message);
      else setCodeError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="class-form ui-root">
      <FormTitle current="Join" onBack={onBack} />
      <form onSubmit={(event) => void join(event)} noValidate>
        <div className="class-form-box">
          <FieldBox
            icon="hash"
            label="Class code"
            placeholder="Class code"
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
            {codeError || "Ask the class admin for the code, or open the invite link they shared."}
          </p>
        </div>

        <div className="class-form-box">
          <h2 className="ui-section-header">Who's cooking</h2>
          <div className="class-form-children">
            {names.map((name, index) => (
              <FieldBox
                key={index}
                icon="user"
                label={index === 0 ? "Child's first name or nickname" : `Child ${index + 1}'s first name or nickname`}
                placeholder="Child's first name or nickname"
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
                Add another child
              </Button>
            </div>
          )}
          <p className={`ui-section-footer${namesError ? " is-error" : ""}`} role={namesError ? "alert" : undefined}>
            {namesError || "Only the class sees this name. It never appears on public pages."}
          </p>
        </div>

        <FormAction
          label="Join"
          busy={busy}
          note="If the class needs approval, you'll see it in Classes as soon as the admin lets you in."
        />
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
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [approve, setApprove] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!token) return <SignInGate title="Create" onBack={onBack} onNeedAuth={onNeedAuth} />;

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setError("Give the class a name.");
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
      setError(err instanceof Error ? err.message : "Couldn't create the class.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="class-form ui-root">
      <FormTitle current="Create" onBack={onBack} />
      <form onSubmit={(event) => void create(event)} noValidate>
        <div className="class-form-box">
          <FieldBox
            icon="users"
            label="Class name"
            placeholder="Class name"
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
                label="Short description (optional)"
                value={description}
                onChange={setDescription}
                placeholder="Short description (optional)"
                maxLength={300}
              />
            </Section>
          </div>
        </div>

        <Section footer="On: you approve each family before they see the class. Off: anyone with the code joins right away.">
          <SwitchRow label="Approve new families" checked={approve} onChange={setApprove} />
        </Section>

        <FormAction label="Create class" busy={busy} note="Next you'll get a code, an invite link and a QR code to share." />
      </form>
    </div>
  );
}
