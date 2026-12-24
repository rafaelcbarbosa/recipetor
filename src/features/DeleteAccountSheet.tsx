import { useState, type FormEvent } from "react";
import { Button, Section, Sheet, TextRow } from "../ui";
import { useT } from "../lib/i18n";

/** The password step of Delete account (DESIGN.md 4.7.1), after the alert on You › Profile. */
export function DeleteAccountSheet({ onClose, onDelete }: { onClose: () => void; onDelete: (password: string) => Promise<string | null> }) {
  const t = useT();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!password) return setError(t("account.error.confirmPassword"));
    setBusy(true);
    setError("");
    const result = await onDelete(password);
    setBusy(false);
    if (result) setError(result);
  }

  return (
    <Sheet title={t("account.sheet.delete")} detent="large" grouped onClose={onClose}>
      <div className="account-sheet">
        <form onSubmit={(event) => void submit(event)} noValidate>
          <Section header={t("account.delete.header")} footer={error || t("account.delete.footer")} error={Boolean(error)}>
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
      </div>
    </Sheet>
  );
}
