import { useCallback, useEffect, useState } from "react";
import { apiFetch, type Notification } from "../lib/api";
import { groupByDay, timeAgo } from "../lib/time";
import { Button, EmptyState, Icon, PullToRefresh, PushedNavBar, Section, SkeletonRows, type IconName } from "../ui";

const LABELS: Record<string, string> = {
  join_request: "New request to join",
  join_approved: "You're approved",
  join_declined: "Request declined",
  member_joined: "A family joined",
  member_removed: "You were removed",
  admin_added: "You're now an admin",
  class_created: "Class created",
};

function iconFor(type: string): IconName {
  if (type === "join_request") return "user-plus";
  if (type.includes("declined") || type.includes("removed")) return "mail";
  return "check-circle";
}

function describe(item: Notification) {
  const className = String(item.payload?.className ?? "");
  const parent = typeof item.payload?.parentName === "string" ? item.payload.parentName : "";
  const message = typeof item.payload?.message === "string" ? item.payload.message : "";
  const label = LABELS[item.type] ?? "Class update";
  return [label, className && `in ${className}`, parent && `· ${parent}`, message && `· ${message}`].filter(Boolean).join(" ");
}

/** Notifications (DESIGN.md 4.12): grouped by day, unread dot, Mark all read. */
export function NotificationsScreen({
  token,
  onBack,
  onOpenClass,
}: {
  token: string | null;
  onBack: () => void;
  onOpenClass: (classId: string) => void;
}) {
  const [items, setItems] = useState<Notification[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ notifications: Notification[] }>("/api/notifications", { token });
      setItems(data.notifications);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load notifications.");
      setItems((current) => current ?? []);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markAll() {
    try {
      await apiFetch("/api/notifications/read", { method: "POST", token, body: JSON.stringify({}) });
      setItems((current) => current?.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't mark notifications read.");
    }
  }

  const unread = items?.some((item) => !item.readAt) ?? false;

  return (
    <div className="notifications ui-root">
      <PushedNavBar
        title="Notifications"
        onBack={onBack}
        trailing={
          unread ? (
            <Button kind="text" main onClick={() => void markAll()}>
              Mark all read
            </Button>
          ) : undefined
        }
      />
      <PullToRefresh onRefresh={load} />
      {error && <p className="ui-section-footer is-error notifications-error" role="alert">{error}</p>}
      {items === null ? (
        <div className="notifications-loading">
          <SkeletonRows count={4} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title="You're all caught up" message="Class requests and approvals show up here." />
      ) : (
        groupByDay(items, (item) => item.createdAt).map((group) => (
          <Section key={group.label} header={group.label}>
            {group.items.map((item) => (
              <li className="ui-row-item" key={item.id}>
                <button
                  type="button"
                  className={`ui-row ui-press has-leading notification-row-v2${item.readAt ? "" : " is-unread"}`}
                  onClick={() => item.classId && onOpenClass(item.classId)}
                  disabled={!item.classId}
                >
                  {!item.readAt && <span className="notification-dot" aria-label="Unread" />}
                  <span className="ui-row-tile">
                    <Icon name={iconFor(item.type)} size={20} />
                  </span>
                  <span className="ui-row-text">
                    <span className="notification-title">{describe(item)}</span>
                    <span className="notification-time">{timeAgo(item.createdAt)}</span>
                  </span>
                  {item.classId && <Icon name="chevron-right" size={14} className="ui-row-chevron" />}
                </button>
              </li>
            ))}
          </Section>
        ))
      )}
    </div>
  );
}
