import { useEffect, useState } from "react";
import { apiFetch, type ClassSummary } from "../lib/api";
import { Badge, Button, EmptyState, LargeTitleHeader, PullToRefresh, Row, Section, SkeletonRows } from "../ui";

/** The last class list loaded, so coming back to the tab shows it at once instead of a placeholder. */
let cachedClasses: { token: string; classes: ClassSummary[] } | null = null;

const classesListeners = new Set<() => void>();

/** A class was joined or created: the list reloads (it stays on screen in the wide layout). */
export function notifyClassesChanged() {
  classesListeners.forEach((listener) => listener());
}

/**
 * Classes (DESIGN.md 4.10): tab root with no toolbar. "Join with a code" and "Create a class" are rows
 * under the class list that push their own pages. Notifications live in the You tab.
 */
export function ClassesScreen({
  token,
  onOpenClass,
  onJoin,
  onOpenJoinForm,
  onOpenCreateForm,
  onNeedAuth,
  selectedId,
}: {
  token: string | null;
  /** Wide layout: the class open in the detail pane. */
  selectedId?: string;
  onOpenClass: (classId: string) => void;
  /** A class still waiting for approval: its join page, with the request. */
  onJoin: (code: string) => void;
  onOpenJoinForm: () => void;
  onOpenCreateForm: () => void;
  onNeedAuth?: () => void;
}) {
  const [classes, setClasses] = useState<ClassSummary[] | null>(() =>
    token && cachedClasses?.token === token ? cachedClasses.classes : null,
  );
  const [error, setError] = useState("");

  async function load() {
    try {
      const data = await apiFetch<{ classes: ClassSummary[] }>("/api/classes", { token });
      setClasses(data.classes);
      if (token) cachedClasses = { token, classes: data.classes };
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load your classes.");
      setClasses((current) => current ?? []);
    }
  }

  useEffect(() => {
    if (!token) return;
    void load();
    const reload = () => void load();
    classesListeners.add(reload);
    return () => {
      classesListeners.delete(reload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!token) {
    return (
      <div className="classes ui-root">
        <LargeTitleHeader title="Classes" />
        <div className="classes-gate">
          <EmptyState
            icon="users"
            title="Cook together"
            message="Join your kid's class or start one for your group."
            actions={
              onNeedAuth ? (
                <Button block onClick={onNeedAuth}>
                  Sign in
                </Button>
              ) : undefined
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="classes ui-root">
      <LargeTitleHeader title="Classes" />
      <PullToRefresh onRefresh={load} />

      {error && <p className="ui-section-footer is-error classes-error" role="alert">{error}</p>}

      {classes === null ? (
        // Shaped and placed like the list, so the page doesn't move when the classes arrive.
        <div className="classes-loading">
          <SkeletonRows count={1} shape="tile" />
        </div>
      ) : classes.length === 0 ? (
        <EmptyState
          icon="users"
          title="No classes yet"
          message="Create a class for your cooking group, or join one with the code your teacher shared."
          actions={
            <>
              <Button block onClick={onOpenJoinForm}>
                Join with a code
              </Button>
              <Button kind="tinted" block onClick={onOpenCreateForm}>
                Create a class
              </Button>
            </>
          }
        />
      ) : (
        <>
        <Section>
          {classes.map((item) => {
            const pending = item.status === "pending";
            const count = item.role === "admin" ? item.pendingApprovals : 0;
            return (
              <Row
                key={item.id}
                selected={item.id === selectedId}
                headline
                leading={<span className="class-tile" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>}
                title={item.name}
                subtitle={
                  pending
                    ? "Waiting for approval"
                    : `${item.memberCount} ${item.memberCount === 1 ? "family" : "families"} · ${item.openCookAlongs} ${
                        item.openCookAlongs === 1 ? "cook-along" : "cook-alongs"
                      }`
                }
                trailing={count > 0 ? <span className="class-count"><Badge count={count} /></span> : undefined}
                chevron
                onClick={() => (pending ? onJoin(item.joinCode ?? "") : onOpenClass(item.id))}
              />
            );
          })}
        </Section>
        <Section>
          <Row icon="log-in" title="Join with a code" chevron onClick={onOpenJoinForm} />
          <Row icon="plus" title="Create a class" chevron onClick={onOpenCreateForm} />
        </Section>
        </>
      )}
    </div>
  );
}

