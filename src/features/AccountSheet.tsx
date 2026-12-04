import { useState, type FormEvent } from "react";
import { Button, Section, Sheet, TextRow } from "../ui";

export type AccountView = "login" | "register" | "verify" | "forgot-password" | "reset-password" | "delete";

const TITLES: Record<AccountView, string> = {
  login: "Sign In",
  register: "Create Account",
  verify: "Verify Email",
  "forgot-password": "Forgot Password",
  "reset-password": "Reset Password",
  delete: "Delete Account",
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
      setInfo("A new code is on its way.");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (view === "login") {
      if (!cleanEmail || !password) return setError("Enter your email and password.");
      void run(() => onSignIn(cleanEmail, password));
    } else if (view === "register") {
      if (!cleanEmail || !password) return setError("Enter your email and a password.");
      if (password.length < 6) return setError("Use at least 6 characters for the password.");
      void run(() => onRegister(cleanEmail, password, name.trim()));
    } else if (view === "verify") {
      if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code from the email.");
      void run(() => onVerify(code.trim()));
    } else if (view === "forgot-password") {
      if (!cleanEmail) return setError("Enter your email.");
      void run(() => onForgot(cleanEmail));
    } else if (view === "reset-password") {
      if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code from the email.");
      if (password.length < 6) return setError("Use at least 6 characters for the new password.");
      void run(() => onReset(code.trim(), password));
    } else if (view === "delete") {
      if (!password) return setError("Enter your password to confirm.");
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
        <Section header="Confirm with your password" {...formFooter("Your favorites and history are removed. Recipes you added stay in the shared library without your name.")}>
          <TextRow label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" enterKeyHint="done" error={Boolean(error)} />
        </Section>
        <div className="account-actions">
          <Button type="submit" kind="danger" block busy={busy}>
            Delete my account
          </Button>
          <Button kind="text" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    );
  } else if (view === "verify" || view === "reset-password") {
    const target = view === "verify" ? verifyEmail : resetEmail;
    body = (
      <form onSubmit={submit} noValidate>
        <Section header={`Code sent to ${target}`} {...formFooter("Check your inbox, and the spam folder too.")}>
          <TextRow label="Code" value={code} onChange={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" enterKeyHint={view === "verify" ? "done" : "next"} error={Boolean(error) && !/^\d{6}$/.test(code)} />
          {view === "reset-password" && (
            <TextRow label="New password" type="password" value={password} onChange={setPassword} autoComplete="new-password" placeholder="At least 6 characters" enterKeyHint="done" />
          )}
        </Section>
        <div className="account-actions">
          <Button type="submit" block busy={busy}>
            {view === "verify" ? "Verify" : "Reset password"}
          </Button>
          <Button kind="text" onClick={() => void resend(view === "verify" ? onResendVerification : onResendReset)}>
            Send a new code
          </Button>
          <Button kind="text" onClick={() => go("login")}>
            Back to sign in
          </Button>
        </div>
      </form>
    );
  } else {
    const isRegister = view === "register";
    const isForgot = view === "forgot-password";
    body = (
      <form onSubmit={submit} noValidate>
        <Section {...formFooter(isForgot ? "We’ll email you a 6-digit code." : undefined)}>
          {isRegister && <TextRow label="Name" value={name} onChange={setName} autoComplete="name" placeholder="Optional" maxLength={80} enterKeyHint="next" />}
          <TextRow label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" inputMode="email" placeholder="you@example.com" enterKeyHint={isForgot ? "send" : "next"} error={Boolean(error) && !email.trim()} />
          {!isForgot && (
            <TextRow label="Password" type="password" value={password} onChange={setPassword} autoComplete={isRegister ? "new-password" : "current-password"} placeholder={isRegister ? "At least 6 characters" : "Required"} enterKeyHint="go" error={Boolean(error) && !password} />
          )}
        </Section>
        <div className="account-actions">
          <Button type="submit" block busy={busy}>
            {isRegister ? "Create account" : isForgot ? "Send code" : "Sign in"}
          </Button>
          {view === "login" && (
            <Button kind="text" onClick={() => go("forgot-password")}>
              Forgot password?
            </Button>
          )}
          <Button kind="text" onClick={() => go(isRegister ? "login" : isForgot ? "login" : "register")}>
            {isRegister ? "I have an account" : isForgot ? "Back to sign in" : "Create an account"}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <Sheet title={TITLES[view]} detent="large" grouped onClose={onClose}>
      <div className="account-sheet">{body}</div>
    </Sheet>
  );
}
