import { useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { Alert, Button, FieldBox, Icon, LargeTitleBreadcrumb } from "../ui";
import { useT } from "../lib/i18n";

/** New passwords (DESIGN.md 4.7.1); the server checks the same. Older, shorter ones still sign in. */
const MIN_PASSWORD_LENGTH = 8;

/** An error from an account action, with the text box it belongs under when the server says so. */
export type AccountError = { message: string; field?: string };
type Result = Promise<AccountError | null>;

const isCode = (code: string) => /^\d{6}$/.test(code);

/** You › … (DESIGN.md 4.7.1): a flat screen at the You level, with a breadcrumb title and the tab bar. */
function AccountPage({ title, onBack, children }: { title: string; onBack: () => void; children?: ReactNode }) {
  const t = useT();
  return (
    <div className="account-page ui-root">
      <LargeTitleBreadcrumb parent={t("tab.you")} parentHref="/you" onParent={onBack} current={title} />
      {children}
    </div>
  );
}

/** A text box with its footer: the error in red, or else the hint. */
function Field({ message, hint, ...box }: Omit<ComponentProps<typeof FieldBox>, "error" | "placeholder"> & { message?: string; hint?: ReactNode }) {
  return (
    <div className="account-field">
      <FieldBox {...box} placeholder={box.label} error={Boolean(message)} />
      {(message || hint) && (
        <p className={`ui-section-footer${message ? " is-error" : ""}`} role={message ? "alert" : undefined}>
          {message || hint}
        </p>
      )}
    </div>
  );
}

type TextBox = { value: string; onChange: (value: string) => void; message?: string; hint?: ReactNode };

function EmailField({ autoComplete = "email", enterKeyHint = "next", ...box }: TextBox & Pick<ComponentProps<typeof FieldBox>, "autoComplete" | "enterKeyHint">) {
  const t = useT();
  return (
    <Field {...box} icon="mail" label={t("account.email")} type="email" inputMode="email" autoComplete={autoComplete} autoCapitalize="off" spellCheck={false} enterKeyHint={enterKeyHint} />
  );
}

function PasswordField({ label, isNew = false, enterKeyHint = "go", ...box }: TextBox & { label: string; isNew?: boolean } & Pick<ComponentProps<typeof FieldBox>, "enterKeyHint">) {
  return <Field {...box} icon="lock" label={label} type="password" autoComplete={isNew ? "new-password" : "current-password"} enterKeyHint={enterKeyHint} />;
}

/** The 6-digit code from the email. Always a code, never a link: a link could open in Safari. */
function CodeField({ onChange, enterKeyHint, ...box }: TextBox & Pick<ComponentProps<typeof FieldBox>, "enterKeyHint">) {
  const t = useT();
  return (
    <Field
      {...box}
      onChange={(value) => onChange(value.replace(/\D/g, "").slice(0, 6))}
      icon="hash"
      label={t("account.code")}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      spellCheck={false}
      enterKeyHint={enterKeyHint}
    />
  );
}

/** "New to Recipetor? Create account": the other page, under the form. */
function SwitchPage({ question, action, href, onOpen }: { question: string; action: string; href: string; onOpen: () => void }) {
  return (
    <p className="account-switch">
      {question}{" "}
      <a
        href={href}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          onOpen();
        }}
      >
        {action}
      </a>
    </p>
  );
}

/** One request at a time, with its error kept under the text box it belongs to. */
function useAccountForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return {
    errors,
    busy,
    clear: (field: string) => setErrors((current) => (current[field] ? { ...current, [field]: "" } : current)),
    /** Shows the problems found on this page; true when there are any. */
    fail(found: Record<string, string>) {
      setErrors(found);
      return Object.values(found).some(Boolean);
    },
    async run(action: () => Result, defaultField: string) {
      if (busy) return;
      setBusy(true);
      setErrors({});
      const error = await action();
      setBusy(false);
      if (error) setErrors({ [error.field ?? defaultField]: error.message });
    },
  };
}

type EmailProps = { email: string; onEmail: (email: string) => void; onBack: () => void };

/** You › Sign in. The email is shared by these pages, so it is typed only once. */
export function SignInScreen({
  email,
  onEmail,
  onBack,
  onSubmit,
  onForgot,
  onCreateAccount,
}: EmailProps & { onSubmit: (email: string, password: string) => Result; onForgot: () => void; onCreateAccount: () => void }) {
  const t = useT();
  const form = useAccountForm();
  const [password, setPassword] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      form.fail(email.trim() ? { password: t("account.error.emailPassword") } : { email: t("account.error.emailPassword") });
      return;
    }
    void form.run(() => onSubmit(email.trim().toLowerCase(), password), "password");
  }

  return (
    <AccountPage title={t("screen.signIn")} onBack={onBack}>
      <form className="account-form" onSubmit={submit} noValidate>
        <EmailField value={email} onChange={(value) => { onEmail(value); form.clear("email"); }} message={form.errors.email} autoComplete="username" />
        <PasswordField label={t("account.password")} value={password} onChange={(value) => { setPassword(value); form.clear("password"); }} message={form.errors.password} />
        <div className="account-forgot">
          <Button kind="text" onClick={onForgot}>
            {t("account.forgotPassword")}
          </Button>
        </div>
        <Button type="submit" block busy={form.busy}>
          {t("account.signIn")}
        </Button>
        <SwitchPage question={t("account.newHere")} action={t("account.createAccount")} href="/you/create-account" onOpen={onCreateAccount} />
      </form>
    </AccountPage>
  );
}

/** You › Create account. */
export function CreateAccountScreen({
  email,
  onEmail,
  onBack,
  onSubmit,
  onSignIn,
}: EmailProps & { onSubmit: (email: string, password: string, name: string) => Result; onSignIn: () => void }) {
  const t = useT();
  const form = useAccountForm();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = {
      email: email.trim() ? "" : t("account.error.email"),
      password: password.length < MIN_PASSWORD_LENGTH ? t("account.error.passwordShort") : "",
    };
    if (form.fail(found)) return;
    void form.run(() => onSubmit(email.trim().toLowerCase(), password, name.trim()), "password");
  }

  return (
    <AccountPage title={t("screen.createAccount")} onBack={onBack}>
      <form className="account-form" onSubmit={submit} noValidate>
        <Field icon="user" label={t("account.firstName")} value={name} onChange={setName} autoComplete="given-name" autoCapitalize="words" maxLength={80} enterKeyHint="next" />
        <EmailField value={email} onChange={(value) => { onEmail(value); form.clear("email"); }} message={form.errors.email} />
        <PasswordField isNew label={t("account.password")} value={password} onChange={(value) => { setPassword(value); form.clear("password"); }} message={form.errors.password} hint={t("account.passwordHint")} />
        <Button type="submit" block busy={form.busy}>
          {t("account.createAccount")}
        </Button>
        <p className="account-note">{t("account.createNote")}</p>
        <SwitchPage question={t("account.haveAccount")} action={t("account.signIn")} href="/you/sign-in" onOpen={onSignIn} />
      </form>
    </AccountPage>
  );
}

/** You › Forgot password. */
export function ForgotPasswordScreen({
  email,
  onEmail,
  onBack,
  onSubmit,
  onSignIn,
}: EmailProps & { onSubmit: (email: string) => Result; onSignIn: () => void }) {
  const t = useT();
  const form = useAccountForm();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form.fail({ email: email.trim() ? "" : t("account.error.email") })) return;
    void form.run(() => onSubmit(email.trim().toLowerCase()), "email");
  }

  return (
    <AccountPage title={t("screen.forgotPassword")} onBack={onBack}>
      <form className="account-form" onSubmit={submit} noValidate>
        <EmailField value={email} onChange={(value) => { onEmail(value); form.clear("email"); }} message={form.errors.email} hint={t("account.forgot.footer")} enterKeyHint="send" />
        <Button type="submit" block busy={form.busy}>
          {t("account.sendCode")}
        </Button>
        <div className="account-links">
          <Button kind="text" onClick={onSignIn}>
            {t("account.backToSignIn")}
          </Button>
        </div>
      </form>
    </AccountPage>
  );
}

/**
 * You › Confirm email (a new account, or a new address from Profile) and You › New password: both start
 * with the code from the email. Signed in, Confirm email has no "Back to sign in".
 */
export function CodeScreen({
  kind,
  sentTo,
  onBack,
  onSubmit,
  onResend,
  onSignIn,
}: {
  kind: "confirm" | "newPassword";
  sentTo: string;
  onBack: () => void;
  onSubmit: (code: string, newPassword: string) => Result;
  onResend: () => Result;
  /** Null while signed in. */
  onSignIn: (() => void) | null;
}) {
  const t = useT();
  const form = useAccountForm();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [resent, setResent] = useState(false);
  const withPassword = kind === "newPassword";

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = {
      code: isCode(code) ? "" : t("account.error.code"),
      password: withPassword && password.length < MIN_PASSWORD_LENGTH ? t("account.error.newPasswordShort") : "",
    };
    if (form.fail(found)) return;
    void form.run(() => onSubmit(code, password), "code");
  }

  async function resend() {
    setResent(false);
    await form.run(async () => {
      const error = await onResend();
      if (!error) setResent(true);
      return error;
    }, "code");
  }

  return (
    <AccountPage title={t(withPassword ? "screen.newPassword" : "screen.confirmEmail")} onBack={onBack}>
      <form className="account-form" onSubmit={submit} noValidate>
        <p className="account-sent">{t("account.code.sentTo", { email: sentTo })}</p>
        <CodeField
          value={code}
          onChange={(value) => { setCode(value); form.clear("code"); }}
          message={form.errors.code}
          hint={<span role="status">{t(resent ? "account.codeResent" : "account.code.footer")}</span>}
          enterKeyHint={withPassword ? "next" : "done"}
        />
        {withPassword && (
          <PasswordField isNew label={t("account.newPassword")} value={password} onChange={(value) => { setPassword(value); form.clear("password"); }} message={form.errors.password} hint={t("account.passwordHint")} enterKeyHint="done" />
        )}
        <Button type="submit" block busy={form.busy}>
          {t(withPassword ? "account.resetPassword" : "account.verify")}
        </Button>
        <div className="account-links">
          <Button kind="text" disabled={form.busy} onClick={() => void resend()}>
            {t("account.sendNewCode")}
          </Button>
          {onSignIn && (
            <Button kind="text" onClick={onSignIn}>
              {t("account.backToSignIn")}
            </Button>
          )}
        </div>
      </form>
    </AccountPage>
  );
}

export type ProfileChanges = { displayName: string; email: string; currentPassword?: string; newPassword?: string };

/** You › Profile: name, email, password and Delete account. No photo for now. */
export function ProfileScreen({
  user,
  onBack,
  onSave,
  onDeleteAccount,
}: {
  /** Null while the session loads. */
  user: { email: string; displayName?: string | null } | null;
  onBack: () => void;
  onSave: (changes: ProfileChanges) => Result;
  /** Opens the password confirmation, after the alert here. */
  onDeleteAccount: () => void;
}) {
  const t = useT();
  if (!user) return <AccountPage title={t("screen.profile")} onBack={onBack} />;
  return (
    <AccountPage title={t("screen.profile")} onBack={onBack}>
      <ProfileForm user={user} onSave={onSave} onDeleteAccount={onDeleteAccount} />
    </AccountPage>
  );
}

function ProfileForm({
  user,
  onSave,
  onDeleteAccount,
}: {
  user: { email: string; displayName?: string | null };
  onSave: (changes: ProfileChanges) => Result;
  onDeleteAccount: () => void;
}) {
  const t = useT();
  const form = useAccountForm();
  const [name, setName] = useState(user.displayName ?? "");
  const [email, setEmail] = useState(user.email);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    // A current password alone changes nothing: password managers fill it in by themselves.
    const found = {
      email: email.trim() ? "" : t("account.error.email"),
      currentPassword: next && !current ? t("account.error.currentPassword") : "",
      newPassword: next && next.length < MIN_PASSWORD_LENGTH ? t("account.error.newPasswordShort") : "",
    };
    if (form.fail(found)) return;
    void form.run(
      () =>
        onSave({
          displayName: name.trim(),
          email: email.trim().toLowerCase(),
          ...(next ? { currentPassword: current, newPassword: next } : {}),
        }),
      "newPassword",
    );
  }

  return (
    <form className="account-form" onSubmit={submit} noValidate>
      <div className="account-tile" aria-hidden="true">
        {(user.displayName || user.email).trim().charAt(0).toUpperCase()}
      </div>
      <Field icon="user" label={t("account.firstName")} value={name} onChange={setName} autoComplete="given-name" autoCapitalize="words" maxLength={80} enterKeyHint="next" />
      <EmailField
        value={email}
        onChange={(value) => { setEmail(value); form.clear("email"); }}
        message={form.errors.email}
        hint={
          <span className="account-verified">
            <Icon name="check" size={15} />
            {t("account.profile.emailFooter")}
          </span>
        }
        enterKeyHint="done"
      />
      <h2 className="ui-section-header account-password-header">{t("account.password")}</h2>
      <PasswordField label={t("account.currentPassword")} value={current} onChange={(value) => { setCurrent(value); form.clear("currentPassword"); }} message={form.errors.currentPassword} enterKeyHint="next" />
      <PasswordField isNew label={t("account.newPassword")} value={next} onChange={(value) => { setNext(value); form.clear("newPassword"); }} message={form.errors.newPassword} hint={t("account.profile.passwordFooter")} enterKeyHint="done" />
      <Button type="submit" block busy={form.busy}>
        {t("common.save")}
      </Button>
      <div className="account-delete">
        <Button kind="text" destructive onClick={() => setConfirmDelete(true)}>
          {t("you.deleteAccount")}
        </Button>
      </div>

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
    </form>
  );
}
