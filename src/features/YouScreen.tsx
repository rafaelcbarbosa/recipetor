import { useRef, useState, type FormEvent } from "react";
import { Alert, Button, ButtonStack, Icon, LargeTitleHeader, Menu, Row, Section, Sheet, TextRow } from "../ui";
import { LANGUAGE_OPTIONS, useLanguageSetting, type LanguageSetting } from "../lib/language";
import { useT } from "../lib/i18n";
import { setUnitSetting, useUnitSetting } from "../lib/unitSystem";

/**
 * You › Language (DESIGN.md 2.9, 4.7): a row like the others, with the choice on the right in
 * --label-2 and chevrons-up-down, opening a menu of Same as phone, English, Português (Brasil).
 */
function LanguageRow({ onChange }: { onChange: (value: LanguageSetting) => void }) {
  const t = useT();
  const setting = useLanguageSetting();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // "Same as phone" is in the app's language; language names are always in their own (DESIGN.md 2.9).
  const options = LANGUAGE_OPTIONS.map((option) => (option.value ? option : { ...option, label: t("language.sameAsPhone") }));
  const current = options.find((option) => option.value === setting) ?? options[0];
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
          <span className="ui-row-title">{t("language.title")}</span>
        </span>
        <span className="ui-row-trailing you-language-value">
          {current.label}
          <Icon name="chevrons-up-down" size={13} />
        </span>
      </button>
      {open && button.current && (
        <Menu
          anchor={button.current}
          label={t("language.title")}
          items={options.map((option) => ({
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

/** You › Units (DESIGN.md 2.10, 4.7): a picker row like Language, choosing how amounts are shown. */
function UnitsRow() {
  const t = useT();
  const setting = useUnitSetting();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const options = [
    { value: "", label: t("units.asWritten") },
    { value: "us", label: t("units.us") },
    { value: "metric", label: t("units.metric") },
  ];
  const current = options.find((option) => option.value === (setting ?? "")) ?? options[0];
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
            <Icon name="ruler" size={20} />
          </span>
        </span>
        <span className="ui-row-text">
          <span className="ui-row-title">{t("units.title")}</span>
        </span>
        <span className="ui-row-trailing you-language-value">
          {current.label}
          <Icon name="chevrons-up-down" size={13} />
        </span>
      </button>
      {open && button.current && (
        <Menu
          anchor={button.current}
          label={t("units.title")}
          items={options.map((option) => ({ value: option.value, label: option.label, checked: option.value === (setting ?? "") }))}
          onSelect={(value) => {
            setOpen(false);
            setUnitSetting(value === "us" || value === "metric" ? value : null);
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
  const t = useT();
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
        <LargeTitleHeader title={t("tab.you")} />
        <div className="account-gate">
          <img className="account-gate-icon" src="/recipetor.svg" alt="" width={72} height={72} />
          <h2>{t("you.gate.title")}</h2>
          <p>{t("you.gate.message")}</p>
          <ButtonStack>
            <Button block onClick={onSignIn}>
              {t("account.signIn")}
            </Button>
            <Button kind="tinted" block onClick={onCreateAccount}>
              {t("account.createAccount")}
            </Button>
          </ButtonStack>
          <Section>
            <Row icon="share" title={t("share.setup.title")} chevron selected={selected === "shareSetup"} onClick={onOpenShareSetup} />
            <LanguageRow onChange={onLanguageChange} />
            <UnitsRow />
            <Row icon="lock" title={t("screen.privacy")} chevron selected={selected === "privacy"} onClick={onOpenPrivacy} />
          </Section>
        </div>
      </div>
    );
  }

  return (
    <div className="you ui-root">
      <LargeTitleHeader title={t("tab.you")} />
      <Section>
        <Row
          // Built like a class row (DESIGN.md 4.7, 4.10): a 44 rounded tile, so both rows are 68 tall.
          leading={
            <span className="class-tile" aria-hidden="true">
              {(user.displayName || user.email).trim().charAt(0).toUpperCase()}
            </span>
          }
          headline
          title={user.displayName || t("pane.you.title")}
          subtitle={user.email}
          chevron
          onClick={openEdit}
        />
      </Section>
      <Section>
        <Row
          icon="bell"
          title={t("screen.notifications")}
          selected={selected === "notifications"}
          trailing={unread > 0 ? <span className="you-badge">{unread > 9 ? "9+" : unread}</span> : undefined}
          chevron
          onClick={onOpenNotifications}
        />
        <Row icon="clock" title={t("screen.history")} chevron selected={selected === "history"} onClick={onOpenHistory} />
        <Row icon="share" title={t("share.setup.title")} chevron selected={selected === "shareSetup"} onClick={onOpenShareSetup} />
        <LanguageRow onChange={onLanguageChange} />
        <UnitsRow />
        <Row icon="lock" title={t("screen.privacy")} chevron selected={selected === "privacy"} onClick={onOpenPrivacy} />
      </Section>
      {user.isSiteAdmin && (
        // Admin pages open outside the app, so they never take over the Home Screen app (DESIGN.md 4.7).
        <Section header={t("you.admin")}>
          <Row icon="activity" title={t("you.telemetry")} href="/telemetry" external />
          <Row icon="workflow" title={t("you.appFlow")} href="/appflow.html" external />
        </Section>
      )}
      <Section>
        <Row title={t("you.signOut")} destructive onClick={onSignOut} />
      </Section>
      <Section>
        <Row title={t("you.deleteAccount")} destructive onClick={() => setConfirmDelete(true)} />
      </Section>

      {editing && (
        <Sheet title={t("you.profile.title")} detent="medium" grouped onClose={() => setEditing(false)} onConfirm={() => void saveName()} confirmLabel={t("common.save")} busy={busy}>
          <form onSubmit={(event) => void saveName(event)} noValidate>
            <Section footer={error || t("you.profile.footer")} error={Boolean(error)}>
              <TextRow label={t("you.profile.name")} value={name} onChange={setName} autoComplete="name" placeholder={t("you.profile.placeholder")} maxLength={80} enterKeyHint="done" />
            </Section>
          </form>
        </Sheet>
      )}

      {confirmDelete && (
        <Alert
          title={t("you.delete.title")}
          message={t("you.delete.message")}
          onDismiss={() => setConfirmDelete(false)}
          actions={[
            { label: t("common.cancel"), kind: "gray", onClick: () => setConfirmDelete(false) },
            {
              label: t("common.continue"),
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
