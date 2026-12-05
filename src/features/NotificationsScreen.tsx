import { useCallback, useEffect, useState } from "react";
import { apiFetch, type Notification } from "../lib/api";
import { groupByDay, timeAgo } from "../lib/time";
import { pushAvailability, pushState, turnOffPush, turnOnPush, type PushState } from "../lib/push";
import { ActionButton, EmptyState, Icon, PullToRefresh, PushedNavBar, Section, SkeletonRows, SwitchRow, type IconName } from "../ui";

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

const PUSH_FOOTERS = {
  available: "Join requests and class updates arrive even when Recipetor is closed.",
  blocked: "Notifications are blocked for Recipetor. Allow them in Settings › Notifications, or in your browser's site settings.",
  "needs-home-screen": "To get notifications on iPhone or iPad, add Recipetor to your Home Screen: tap Share, then Add to Home Screen, and open it from there.",
  unsupported: "This browser can't show notifications. Class updates still arrive by email.",
};

/** "Notifications on this device" (DESIGN.md 4.12, 5.6): one switch, with what to do when it can't be turned on. */
function PushSwitch({ token }: { token: string | null }) {
  const availability = pushAvailability();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void pushState().then((value) => active && setState(value));
    return () => {
      active = false;
    };
  }, []);

  async function change(on: boolean) {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      setState(on ? await turnOnPush(token) : await turnOffPush(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change notifications.");
      setState(await pushState());
    } finally {
      setBusy(false);
    }
  }

  const footer =
    error ||
    (availability !== "available" ? PUSH_FOOTERS[availability] : state === "blocked" ? PUSH_FOOTERS.blocked : PUSH_FOOTERS.available);
  return (
    <Section footer={footer}>
      <SwitchRow
        label="Notifications on this device"
        checked={state === "on"}
        disabled={!token || busy || state === null || availability !== "available" || state === "blocked"}
        onChange={(on) => void change(on)}
      />
    </Section>
  );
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
          unread ? <ActionButton icon="check-check" label="Mark all read" onClick={() => void markAll()} /> : undefined
        }
      />
      <PullToRefresh onRefresh={load} />
      {error && <p className="ui-section-footer is-error notifications-error" role="alert">{error}</p>}
      <PushSwitch token={token} />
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
