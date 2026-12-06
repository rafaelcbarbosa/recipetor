import { useRef, useState, type FormEvent } from "react";
import { Alert, Button, ButtonStack, Icon, LargeTitleHeader, Menu, Row, Section, Sheet, TextRow } from "../ui";
import { LANGUAGE_OPTIONS, useLanguageSetting, type LanguageSetting } from "../lib/language";

/**
 * You › Language (DESIGN.md 2.9, 4.7): a row like the others, with the choice on the right in
 * --label-2 and chevrons-up-down, opening a menu of Same as phone, English, Português (Brasil).
 */
function LanguageRow({ onChange }: { onChange: (value: LanguageSetting) => void }) {
  const setting = useLanguageSetting();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const current = LANGUAGE_OPTIONS.find((option) => option.value === setting) ?? LANGUAGE_OPTIONS[0];
  return (
    <li className="ui-row-item">
      <button
        ref={button}
        type="button"
        className="ui-row ui-press has-leading"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="ui-row-leading">
          <span className="ui-row-tile">
            <Icon name="globe" size={20} />
          </span>
        </span>
        <span className="ui-row-text">
          <span className="ui-row-title">Language</span>
        </span>
        <span className="ui-row-trailing you-language-value">
          {current.label}
          <Icon name="chevrons-up-down" size={13} />
        </span>
      </button>
      {open && button.current && (
        <Menu
          anchor={button.current}
          label="Language"
          items={LANGUAGE_OPTIONS.map((option) => ({
            value: option.value ?? "",
            label: option.label,
            checked: option.value === setting,
          }))}
          onSelect={(value) => {
            setOpen(false);
            onChange(value === "en" || value === "pt-BR" ? value : null);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

type User = { email: string; displayName?: string | null; isSiteAdmin?: boolean; language?: LanguageSetting };

/**
 * You (DESIGN.md 4.7), a tab root that replaces the v2.0 Account sheet: the signed-out gate, or the
 * profile, Notifications, History, Privacy, Admin (Telemetry, App flow), Sign out and Delete account.
 * Sign in, create account and the delete password step stay in the Account sheet.
 */
export function YouScreen({
  user,
  unread,
  onSignIn,
  onCreateAccount,
  onOpenNotifications,
  onOpenHistory,
  onOpenPrivacy,
  onOpenShareSetup,
  onLanguageChange,
  onSignOut,
  onDeleteAccount,
  onSaveName,
  selected,
}: {
  /** Wide layout: the page open in the detail pane ("notifications", "history"…), to highlight its row. */
  selected?: string;
  user: User | null;
  unread: number;
  onSignIn: () => void;
  onCreateAccount: () => void;
  onOpenNotifications: () => void;
  onOpenHistory: () => void;
  onOpenPrivacy: () => void;
  onOpenShareSetup: () => void;
  onLanguageChange: (value: LanguageSetting) => void;
  onSignOut: () => void;
  /** Opens the password confirmation, after the alert here. */
  onDeleteAccount: () => void;
  onSaveName: (name: string) => Promise<string | null>;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function openEdit() {
    setName(user?.displayName ?? "");
    setError("");
    setEditing(true);
  }

  async function saveName(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await onSaveName(name.trim());
    setBusy(false);
    if (result) setError(result);
    else setEditing(false);
  }

  if (!user) {
    return (
      <div className="you ui-root">
        <LargeTitleHeader title="You" />
        <div className="account-gate">
          <span className="account-gate-icon" aria-hidden="true">
            <Icon name="user" size={28} />
          </span>
          <h2>Sign in to Recipetor</h2>
          <p>Save favorites, rate recipes and join classes.</p>
          <ButtonStack>
            <Button block onClick={onSignIn}>
              Sign in
            </Button>
            <Button kind="tinted" block onClick={onCreateAccount}>
              Create account
            </Button>
          </ButtonStack>
          <Section>
            <Row icon="share" title="Share to Recipetor" chevron selected={selected === "shareSetup"} onClick={onOpenShareSetup} />
            <LanguageRow onChange={onLanguageChange} />
            <Row icon="lock" title="Privacy" chevron selected={selected === "privacy"} onClick={onOpenPrivacy} />
          </Section>
        </div>
      </div>
    );
  }

  return (
    <div className="you ui-root">
      <LargeTitleHeader title="You" />
      <Section>
        <Row
          // Built like a class row (DESIGN.md 4.7, 4.10): a 44 rounded tile, so both rows are 68 tall.
          leading={
            <span className="class-tile" aria-hidden="true">
              {(user.displayName || user.email).trim().charAt(0).toUpperCase()}
            </span>
          }
          headline
          title={user.displayName || "Your account"}
          subtitle={user.email}
          chevron
          onClick={openEdit}
        />
      </Section>
      <Section>
        <Row
          icon="bell"
          title="Notifications"
          selected={selected === "notifications"}
          trailing={unread > 0 ? <span className="you-badge">{unread > 9 ? "9+" : unread}</span> : undefined}
          chevron
          onClick={onOpenNotifications}
        />
        <Row icon="clock" title="History" chevron selected={selected === "history"} onClick={onOpenHistory} />
        <Row icon="share" title="Share to Recipetor" chevron selected={selected === "shareSetup"} onClick={onOpenShareSetup} />
        <LanguageRow onChange={onLanguageChange} />
        <Row icon="lock" title="Privacy" chevron selected={selected === "privacy"} onClick={onOpenPrivacy} />
      </Section>
      {user.isSiteAdmin && (
        // Admin pages open outside the app, so they never take over the Home Screen app (DESIGN.md 4.7).
        <Section header="Admin">
          <Row icon="activity" title="Telemetry" href="/telemetry" external />
          <Row icon="workflow" title="App flow" href="/appflow.html" external />
        </Section>
      )}
      <Section>
        <Row title="Sign out" destructive onClick={onSignOut} />
      </Section>
      <Section>
        <Row title="Delete account" destructive onClick={() => setConfirmDelete(true)} />
      </Section>

      {editing && (
        <Sheet title="Profile" detent="medium" grouped onClose={() => setEditing(false)} onConfirm={() => void saveName()} confirmLabel="Save" busy={busy}>
          <form onSubmit={(event) => void saveName(event)} noValidate>
            <Section footer={error || "Shown to the families in your classes."} error={Boolean(error)}>
              <TextRow label="Name" value={name} onChange={setName} autoComplete="name" placeholder="Your name" maxLength={80} enterKeyHint="done" />
            </Section>
          </form>
        </Sheet>
      )}

      {confirmDelete && (
        <Alert
          title="Delete your account?"
          message="This permanently deletes your account, favorites and history. You can't undo this."
          onDismiss={() => setConfirmDelete(false)}
          actions={[
            { label: "Cancel", kind: "gray", onClick: () => setConfirmDelete(false) },
            {
              label: "Continue",
              kind: "danger",
              onClick: () => {
                setConfirmDelete(false);
                onDeleteAccount();
              },
            },
          ]}
        />
      )}
    </div>
  );
}
