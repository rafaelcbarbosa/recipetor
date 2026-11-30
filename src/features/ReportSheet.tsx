import { useState } from "react";
import { Icon, MultilineRow, Row, Section, Sheet } from "../ui";

export const REPORT_REASONS = [
  ["inappropriate", "Inappropriate content"],
  ["not-a-recipe", "Not a recipe"],
  ["privacy", "Shares someone's private information"],
  ["copyright", "Copyright"],
  ["spam", "Spam"],
  ["other", "Something else"],
] as const;

/** Report a public recipe (DESIGN.md 4.13): reason, optional note, send. `onSend` returns an error or null. */
export function ReportSheet({
  onSend,
  onClose,
}: {
  onSend: (reason: string, details: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<string>("inappropriate");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    if (busy) return;
    setBusy(true);
    const result = await onSend(reason, details.trim());
    setBusy(false);
    if (result) setError(result);
  }

  return (
    <Sheet title="Report Recipe" detent="large" grouped onClose={onClose} onConfirm={() => void send()} confirmLabel="Send report" busy={busy}>
      <Section header="Reason">
        {REPORT_REASONS.map(([value, label]) => (
          <Row
            key={value}
            title={label}
            onClick={() => setReason(value)}
            trailing={reason === value ? <Icon name="check" size={20} className="report-check" /> : undefined}
          />
        ))}
      </Section>
      <Section header="Details" footer={error || "Optional. The site admin reviews every report."} error={Boolean(error)}>
        <MultilineRow label="Details" value={details} onChange={setDetails} placeholder="What's wrong with it?" maxLength={500} />
      </Section>
    </Sheet>
  );
}
