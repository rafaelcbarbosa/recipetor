import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Alert } from "./Overlay";
import { t } from "../lib/i18n";

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Ask for one line of optional text (e.g. a message to a family). */
  input?: { label: string; placeholder?: string };
};

function ConfirmDialog({ options, done }: { options: ConfirmOptions; done: (ok: boolean, value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <Alert
      title={options.title}
      message={options.message}
      onDismiss={() => done(false, "")}
      actions={[
        { label: options.cancelLabel ?? t("common.cancel"), kind: "gray", onClick: () => done(false, "") },
        { label: options.confirmLabel, kind: options.destructive ? "danger" : "filled", onClick: () => done(true, value.trim()) },
      ]}
    >
      {options.input && (
        <input
          className="ui-alert-input"
          aria-label={options.input.label}
          placeholder={options.input.placeholder}
          value={value}
          maxLength={300}
          onChange={(event) => setValue(event.target.value)}
        />
      )}
    </Alert>
  );
}

/**
 * The v2 alert as a promise, in place of window.confirm / window.prompt (DESIGN.md 3.10).
 * Resolves `{ ok, value }` once the person chooses.
 */
export function confirmAlert(options: ConfirmOptions): Promise<{ ok: boolean; value: string }> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (ok: boolean, value: string) => {
      root.unmount();
      host.remove();
      resolve({ ok, value });
    };
    root.render(<ConfirmDialog options={options} done={done} />);
  });
}
