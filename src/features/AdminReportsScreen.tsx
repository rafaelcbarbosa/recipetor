import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { timeAgo } from "../lib/time";
import { Alert, Button, ButtonStack, EmptyState, PushedNavBar, Row, Section, Segmented, Sheet, SkeletonRows } from "../ui";

type Report = {
  id: string;
  recipeId: string;
  recipeTitle: string;
  recipeVisibility: "private" | "class" | "public" | null;
  reporterEmail: string | null;
  reason: string;
  details: string;
  status: string;
  createdAt: string;
};

const REASON_LABELS: Record<string, string> = {
  inappropriate: "Inappropriate content",
  "not-a-recipe": "Not a recipe",
  privacy: "Private information",
  copyright: "Copyright",
  spam: "Spam",
  other: "Something else",
};

type Status = "open" | "resolved" | "all";

/** Admin reports (DESIGN.md 4.16): site admin only. Rows open a detail sheet with Hide recipe / Dismiss. */
export function AdminReportsScreen({
  token,
  onBack,
  onOpenRecipe,
}: {
  token: string | null;
  onBack: () => void;
  onOpenRecipe: (recipeId: string) => void;
}) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [status, setStatus] = useState<Status>("open");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Report | null>(null);
  const [confirmHide, setConfirmHide] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ reports: Report[] }>(`/api/admin/reports?status=${status}`, { token });
      setReports(data.reports);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load reports.");
      setReports((current) => current ?? []);
    }
  }, [status, token]);

  useEffect(() => {
    setReports(null);
    void load();
  }, [load]);

  async function resolve(report: Report, action: "dismiss" | "unpublish") {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/reports/${report.id}/resolve`, { method: "POST", token, body: JSON.stringify({ action }) });
      setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update that report.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-reports ui-root">
      <PushedNavBar title="Admin Reports" onBack={onBack} />
      <div className="admin-reports-filter">
        <Segmented
          label="Report status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: "Open" },
            { value: "resolved", label: "Resolved" },
            { value: "all", label: "All" },
          ]}
        />
      </div>

      {error && <p className="ui-section-footer is-error admin-reports-error" role="alert">{error}</p>}

      {reports === null ? (
        <div className="admin-reports-loading">
          <SkeletonRows count={4} />
        </div>
      ) : reports.length === 0 ? (
        <EmptyState icon="flag" title="Nothing to review" message="Reports from Discover show up here." />
      ) : (
        <Section header={`${reports.length} ${reports.length === 1 ? "report" : "reports"}`}>
          {reports.map((report) => (
            <Row
              key={report.id}
              headline
              title={report.recipeTitle}
              subtitle={`${REASON_LABELS[report.reason] ?? report.reason} · ${timeAgo(report.createdAt)}${
                report.status === "open" ? "" : " · resolved"
              }`}
              chevron
              onClick={() => setSelected(report)}
            />
          ))}
        </Section>
      )}

      {selected && (
        <Sheet title="Report" detent="large" grouped onClose={() => setSelected(null)}>
          <Section header={selected.recipeTitle}>
            <Row title="Reason" trailing={REASON_LABELS[selected.reason] ?? selected.reason} />
            <Row title="Reported" trailing={timeAgo(selected.createdAt)} />
            <Row title="By" trailing={selected.reporterEmail ?? "Unknown"} />
            <Row
              title="Recipe is"
              trailing={selected.recipeVisibility ? selected.recipeVisibility[0].toUpperCase() + selected.recipeVisibility.slice(1) : "Deleted"}
            />
          </Section>
          {selected.details && (
            <Section header="Details">
              <li className="ui-row-item">
                <p className="ui-row admin-reports-details">{selected.details}</p>
              </li>
            </Section>
          )}
          {selected.recipeVisibility && (
            <Section>
              <Row title="View recipe" chevron onClick={() => onOpenRecipe(selected.recipeId)} />
            </Section>
          )}
          {selected.status === "open" && (
            <div className="admin-reports-actions">
              <ButtonStack>
                {selected.recipeVisibility === "public" && (
                  <Button kind="danger" block disabled={busy} onClick={() => setConfirmHide(true)}>
                    Hide recipe
                  </Button>
                )}
                <Button kind="gray" block busy={busy} onClick={() => void resolve(selected, "dismiss")}>
                  Dismiss
                </Button>
              </ButtonStack>
            </div>
          )}
        </Sheet>
      )}

      {confirmHide && selected && (
        <Alert
          title="Hide this recipe?"
          message="It becomes private again and leaves Discover. The report is closed."
          onDismiss={() => setConfirmHide(false)}
          actions={[
            { label: "Cancel", kind: "gray", onClick: () => setConfirmHide(false) },
            {
              label: "Hide",
              kind: "danger",
              onClick: () => {
                setConfirmHide(false);
                void resolve(selected, "unpublish");
              },
            },
          ]}
        />
      )}
    </div>
  );
}
