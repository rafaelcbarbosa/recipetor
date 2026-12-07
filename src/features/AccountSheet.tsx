import { useState, type FormEvent } from "react";
import { Button, Section, Sheet, TextRow } from "../ui";
import { useT, type MessageKey } from "../lib/i18n";

export type AccountView = "login" | "register" | "verify" | "forgot-password" | "reset-password" | "delete";

const TITLES: Record<AccountView, MessageKey> = {
  login: "account.sheet.login",
  register: "account.sheet.register",
  verify: "account.sheet.verify",
  "forgot-password": "account.sheet.forgot",
  "reset-password": "account.sheet.reset",
  delete: "account.sheet.delete",
};

/**
 * Account sheet (DESIGN.md 4.7): sign in, create account, email codes and the delete-account password
 * step. The profile itself is the You tab. Actions return an error to show under the form, or null.
 */
export function AccountSheet({
  view,
  verifyEmail,
  resetEmail,
  onView,
  onClose,
  onSignIn,
  onRegister,
  onVerify,
  onResendVerification,
  onForgot,
  onReset,
  onResendReset,
  onDeleteAccount,
}: {
  view: AccountView;
  verifyEmail: string;
  resetEmail: string;
  onView: (view: AccountView) => void;
  onClose: () => void;
  onSignIn: (email: string, password: string) => Promise<string | null>;
  onRegister: (email: string, password: string, displayName: string) => Promise<string | null>;
  onVerify: (code: string) => Promise<string | null>;
  onResendVerification: () => Promise<string | null>;
  onForgot: (email: string) => Promise<string | null>;
  onReset: (code: string, newPassword: string) => Promise<string | null>;
  onResendReset: () => Promise<string | null>;
  onDeleteAccount: (password: string) => Promise<string | null>;
}) {
  const t = useT();
  const [email, setEmail] = useState(resetEmail || verifyEmail);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  function go(next: AccountView) {
    setError("");
    setInfo("");
    setPassword("");
    setCode("");
    onView(next);
  }

  async function run(action: () => Promise<string | null>) {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await action();
    setBusy(false);
    if (result) setError(result);
  }

  async function resend(action: () => Promise<string | null>) {
    const result = await action();
    if (result) setError(result);
    else {
      setError("");
      setInfo(t("account.codeResent"));
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (view === "login") {
      if (!cleanEmail || !password) return setError(t("account.error.emailPassword"));
      void run(() => onSignIn(cleanEmail, password));
    } else if (view === "register") {
      if (!cleanEmail || !password) return setError(t("account.error.emailNewPassword"));
      if (password.length < 6) return setError(t("account.error.passwordShort"));
      void run(() => onRegister(cleanEmail, password, name.trim()));
    } else if (view === "verify") {
      if (!/^\d{6}$/.test(code.trim())) return setError(t("account.error.code"));
      void run(() => onVerify(code.trim()));
    } else if (view === "forgot-password") {
      if (!cleanEmail) return setError(t("account.error.email"));
      void run(() => onForgot(cleanEmail));
    } else if (view === "reset-password") {
      if (!/^\d{6}$/.test(code.trim())) return setError(t("account.error.code"));
      if (password.length < 6) return setError(t("account.error.newPasswordShort"));
      void run(() => onReset(code.trim(), password));
    } else if (view === "delete") {
      if (!password) return setError(t("account.error.confirmPassword"));
      void run(() => onDeleteAccount(password));
    }
  }

  const footer = error || info;
  const formFooter = (fallback?: string) => ({
    footer: footer || fallback,
    error: Boolean(error),
  });

  let body;
  if (view === "delete") {
    body = (
      <form onSubmit={submit} noValidate>
        <Section header={t("account.delete.header")} {...formFooter(t("account.delete.footer"))}>
          <TextRow label={t("account.password")} type="password" value={password} onChange={setPassword} autoComplete="current-password" enterKeyHint="done" error={Boolean(error)} />
        </Section>
        <div className="account-actions">
          <Button type="submit" kind="danger" block busy={busy}>
            {t("account.delete.action")}
          </Button>
          <Button kind="text" onClick={onClose}>
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    );
  } else if (view === "verify" || view === "reset-password") {
    const target = view === "verify" ? verifyEmail : resetEmail;
    body = (
      <form onSubmit={submit} noValidate>
        <Section header={t("account.code.sentTo", { email: target })} {...formFooter(t("account.code.footer"))}>
          <TextRow label={t("account.code")} value={code} onChange={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" enterKeyHint={view === "verify" ? "done" : "next"} error={Boolean(error) && !/^\d{6}$/.test(code)} />
          {view === "reset-password" && (
            <TextRow label={t("account.newPassword")} type="password" value={password} onChange={setPassword} autoComplete="new-password" placeholder={t("account.passwordHint")} enterKeyHint="done" />
          )}
        </Section>
        <div className="account-actions">
          <Button type="submit" block busy={busy}>
            {view === "verify" ? t("account.verify") : t("account.resetPassword")}
          </Button>
          <Button kind="text" onClick={() => void resend(view === "verify" ? onResendVerification : onResendReset)}>
            {t("account.sendNewCode")}
          </Button>
          <Button kind="text" onClick={() => go("login")}>
            {t("account.backToSignIn")}
          </Button>
        </div>
      </form>
    );
  } else {
    const isRegister = view === "register";
    const isForgot = view === "forgot-password";
    body = (
      <form onSubmit={submit} noValidate>
        <Section {...formFooter(isForgot ? t("account.forgot.footer") : undefined)}>
          {isRegister && <TextRow label={t("you.profile.name")} value={name} onChange={setName} autoComplete="name" placeholder={t("common.optional")} maxLength={80} enterKeyHint="next" />}
          <TextRow label={t("account.email")} type="email" value={email} onChange={setEmail} autoComplete="email" inputMode="email" placeholder={t("account.emailPlaceholder")} enterKeyHint={isForgot ? "send" : "next"} error={Boolean(error) && !email.trim()} />
          {!isForgot && (
            <TextRow label={t("account.password")} type="password" value={password} onChange={setPassword} autoComplete={isRegister ? "new-password" : "current-password"} placeholder={isRegister ? t("account.passwordHint") : t("common.required")} enterKeyHint="go" error={Boolean(error) && !password} />
          )}
        </Section>
        <div className="account-actions">
          <Button type="submit" block busy={busy}>
            {isRegister ? t("account.createAccount") : isForgot ? t("account.sendCode") : t("account.signIn")}
          </Button>
          {view === "login" && (
            <Button kind="text" onClick={() => go("forgot-password")}>
              {t("account.forgotPassword")}
            </Button>
          )}
          <Button kind="text" onClick={() => go(isRegister ? "login" : isForgot ? "login" : "register")}>
            {isRegister ? t("account.haveAccount") : isForgot ? t("account.backToSignIn") : t("account.createAnAccount")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <Sheet title={t(TITLES[view])} detent="large" grouped onClose={onClose}>
      <div className="account-sheet">{body}</div>
    </Sheet>
  );
}
