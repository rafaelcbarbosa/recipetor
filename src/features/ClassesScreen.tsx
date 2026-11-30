import { useEffect, useRef, useState } from "react";
import { apiFetch, type ClassSummary } from "../lib/api";
import {
  Badge,
  Button,
  EmptyState,
  LargeTitleHeader,
  Menu,
  MultilineRow,
  PullToRefresh,
  Row,
  Section,
  Sheet,
  SkeletonRows,
  SwitchRow,
  TextRow,
  ToolbarButton,
} from "../ui";

/** Classes (DESIGN.md 4.10): tab root. Create and Join are medium sheets; Notifications is pushed. */
export function ClassesScreen({
  token,
  onOpenClass,
  onJoin,
  onOpenNotifications,
  onNeedAuth,
}: {
  token: string | null;
  onOpenClass: (classId: string) => void;
  onJoin: (code: string) => void;
  onOpenNotifications: () => void;
  onOpenReports?: () => void;
  onOpenPrivacy?: () => void;
  onBack?: () => void;
  onNeedAuth?: () => void;
}) {
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [error, setError] = useState("");
  const [unread, setUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<HTMLSpanElement>(null);
  const [sheet, setSheet] = useState<"create" | "join" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [approve, setApprove] = useState(true);
  const [joinCode, setJoinCode] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const data = await apiFetch<{ classes: ClassSummary[]; unread: number }>("/api/classes", { token });
      setClasses(data.classes);
      setUnread(data.unread ?? 0);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load your classes.");
      setClasses((current) => current ?? []);
    }
  }

  useEffect(() => {
    if (token) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function openSheet(kind: "create" | "join") {
    setFormError("");
    setSheet(kind);
  }

  async function createClass() {
    if (busy) return;
    if (!name.trim()) {
      setFormError("Give the class a name.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const data = await apiFetch<{ class: ClassSummary }>("/api/classes", {
        method: "POST",
        token,
        body: JSON.stringify({ name: name.trim(), description: description.trim(), joinMode: approve ? "approve" : "open" }),
      });
      setSheet(null);
      setName("");
      setDescription("");
      onOpenClass(data.class.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't create the class.");
    } finally {
      setBusy(false);
    }
  }

  function joinWithCode() {
    const code = joinCode.trim();
    if (!code) {
      setFormError("Enter the code your teacher shared.");
      return;
    }
    setSheet(null);
    setJoinCode("");
    onJoin(code);
  }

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
      <LargeTitleHeader
        title="Classes"
        trailing={
          <>
            <ToolbarButton icon="bell" label="Notifications" badge={unread} onClick={onOpenNotifications} />
            <span ref={moreRef} className="ui-menu-anchor">
              <ToolbarButton icon="ellipsis" label="More" onClick={() => setMenuOpen((open) => !open)} />
            </span>
          </>
        }
      />
      {menuOpen && moreRef.current && (
        <Menu
          anchor={moreRef.current}
          label="Classes"
          items={[
            { value: "create", label: "Create a class" },
            { value: "join", label: "Join with a code" },
          ]}
          onSelect={(value) => {
            setMenuOpen(false);
            openSheet(value as "create" | "join");
          }}
          onClose={() => setMenuOpen(false)}
        />
      )}
      <PullToRefresh onRefresh={load} />

      {error && <p className="ui-section-footer is-error classes-error" role="alert">{error}</p>}

      {classes === null ? (
        <div className="classes-loading">
          <SkeletonRows count={3} />
        </div>
      ) : classes.length === 0 ? (
        <EmptyState
          icon="users"
          title="No classes yet"
          message="Create a class for your cooking group, or join one with the code your teacher shared."
          actions={
            <>
              <Button block onClick={() => openSheet("join")}>
                Join with a code
              </Button>
              <Button kind="tinted" block onClick={() => openSheet("create")}>
                Create a class
              </Button>
            </>
          }
        />
      ) : (
        <Section>
          {classes.map((item) => {
            const pending = item.status === "pending";
            const count = item.role === "admin" ? item.pendingApprovals : 0;
            return (
              <Row
                key={item.id}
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
      )}

      {sheet === "create" && (
        <Sheet title="New Class" detent="large" grouped onClose={() => setSheet(null)} onConfirm={() => void createClass()} confirmLabel="Create" busy={busy}>
          <Section footer={formError || "You become the class admin. Parents add their child's name when they join."} error={Boolean(formError)}>
            <TextRow label="Name" value={name} onChange={setName} placeholder="Thursday cooking club" maxLength={80} enterKeyHint="next" error={Boolean(formError) && !name.trim()} />
            <MultilineRow label="Description" value={description} onChange={setDescription} placeholder="What this class is about (optional)" maxLength={300} />
          </Section>
          <Section footer={approve ? "Recommended. You approve families before they see anything." : "Families join instantly with the class code."}>
            <SwitchRow label="Approve new families" checked={approve} onChange={setApprove} />
          </Section>
          <div className="classes-sheet-action">
            <Button block busy={busy} onClick={() => void createClass()}>
              Create
            </Button>
          </div>
        </Sheet>
      )}

      {sheet === "join" && (
        <Sheet title="Join a Class" detent="medium" grouped onClose={() => setSheet(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              joinWithCode();
            }}
            noValidate
          >
            <Section footer={formError || "Ask the class admin for the code, like ABCD-2345."} error={Boolean(formError)}>
              <li className="ui-row-item">
                <div className={`ui-field-row${formError ? " is-error" : ""}`}>
                  <label className="ui-field-label" htmlFor="class-code">
                    Code
                  </label>
                  <input
                    id="class-code"
                    value={joinCode}
                    onChange={(event) => {
                      setJoinCode(event.target.value.toUpperCase());
                      setFormError("");
                    }}
                    placeholder="ABCD-2345"
                    autoCapitalize="characters"
                    autoComplete="off"
                    enterKeyHint="go"
                  />
                </div>
              </li>
            </Section>
            <div className="classes-sheet-action">
              <Button type="submit" block>
                Join
              </Button>
            </div>
          </form>
        </Sheet>
      )}
    </div>
  );
}

