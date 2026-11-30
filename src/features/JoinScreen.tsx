import { useCallback, useEffect, useState } from "react";
import { apiFetch, type ClassSummary } from "../lib/api";
import { Alert, Button, ButtonStack, EmptyState, PushedNavBar, Row, Section, SkeletonRows, TextRow } from "../ui";

type Lookup = {
  id: string;
  name: string;
  description: string;
  joinMode: "approve" | "open";
  accepting: boolean;
  archived: boolean;
};

/** Join (DESIGN.md 4.14): `/join/:code`, full screen outside the tabs. */
export function JoinScreen({
  code,
  token,
  onNeedAuth,
  onOpenClass,
  onBack,
}: {
  code: string;
  token: string | null;
  onNeedAuth: () => void;
  onOpenClass: (classId: string) => void;
  onBack: () => void;
}) {
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [membership, setMembership] = useState<{ status: string; role: string } | null>(null);
  const [names, setNames] = useState<string[]>([""]);
  const [parentName, setParentName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [result, setResult] = useState<{ pending: boolean; class?: ClassSummary } | null>(null);

  useEffect(() => {
    if (!token) return;
    apiFetch<{ user: { displayName?: string | null; email: string } }>("/api/auth/me", { token })
      .then((data) => setParentName((current) => current || data.user.displayName || ""))
      .catch(() => undefined);
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch<{ class: Lookup; membership: { status: string; role: string } | null }>(
      `/api/classes/lookup?code=${encodeURIComponent(code)}`,
      { token },
    )
      .then((data) => {
        if (cancelled) return;
        setLookup(data.class);
        setMembership(data.membership);
        setError("");
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code, token, refreshKey]);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  async function join() {
    const children = names.map((name) => name.trim()).filter(Boolean);
    if (children.length === 0) {
      setError("Enter your child's first name or nickname.");
      return;
    }
    setJoining(true);
    setError("");
    try {
      if (parentName.trim()) {
        await apiFetch("/api/auth/profile", { method: "PATCH", token, body: JSON.stringify({ displayName: parentName.trim() }) }).catch(
          () => undefined,
        );
      }
      const data = await apiFetch<{ pending: boolean; class: ClassSummary }>("/api/classes/join", {
        method: "POST",
        token,
        body: JSON.stringify({ code, children }),
      });
      setResult({ pending: data.pending, class: data.class });
      if (!data.pending && data.class?.id) onOpenClass(data.class.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't join that class.");
    } finally {
      setJoining(false);
    }
  }

  async function cancelRequest() {
    if (!lookup) return;
    setError("");
    try {
      await apiFetch(`/api/classes/${lookup.id}/cancel-request`, { method: "POST", token });
      setResult(null);
      setMembership(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't cancel that request.");
    }
  }

  let body;
  if (loading) {
    body = (
      <div className="join-loading">
        <SkeletonRows count={2} />
      </div>
    );
  } else if (!lookup) {
    body = <EmptyState icon="users" title="That code doesn’t work" message={error || "Ask your child's teacher for a new link or code."} />;
  } else if (membership?.status === "approved") {
    body = (
      <EmptyState
        icon="check-circle"
        title={lookup.name}
        message="You're already in this class."
        actions={<Button onClick={() => onOpenClass(lookup.id)}>Open class</Button>}
      />
    );
  } else if (result?.pending || membership?.status === "pending") {
    const children = names.map((name) => name.trim()).filter(Boolean);
    body = (
      <>
        <EmptyState
          icon="clock"
          title="Waiting for approval"
          message={`The admin of ${lookup.name} will let you in soon. You'll get an email when you're approved.`}
          actions={
            <>
              <Button kind="gray" onClick={refresh}>
                Check again
              </Button>
              <Button kind="text" destructive onClick={() => setConfirmCancel(true)}>
                Cancel request
              </Button>
            </>
          }
        />
        {(parentName.trim() || children.length > 0) && (
          <Section header="Your request" footer={error || undefined} error={Boolean(error)}>
            {parentName.trim() && <Row title="Your name" trailing={parentName.trim()} />}
            {children.length > 0 && <Row title={children.length === 1 ? "Child" : "Children"} trailing={children.join(", ")} />}
          </Section>
        )}
      </>
    );
  } else if (!lookup.accepting) {
    body = <EmptyState icon="lock" title="This class isn't taking new families" message="The admin may have paused joining or archived the class." />;
  } else {
    body = (
      <>
        <div className="join-card">
          <h2>{lookup.name}</h2>
          <p>You've been invited to join</p>
          {lookup.description && <p className="join-description">{lookup.description}</p>}
          <p className="join-mode">{lookup.joinMode === "open" ? "Anyone with this code can join." : "A class admin reviews each request."}</p>
        </div>
        {!token ? (
          <div className="join-actions">
            <ButtonStack>
              <Button block onClick={onNeedAuth}>
                Sign in to join
              </Button>
              <Button kind="tinted" block onClick={onNeedAuth}>
                Create account
              </Button>
            </ButtonStack>
            <p className="join-note">Parents hold the account. Your child's name is only visible to this class.</p>
          </div>
        ) : (
          <>
            <Section header="Who is joining?" footer={error || "Only this class sees your child's name. It never appears on public pages."} error={Boolean(error)}>
              <TextRow label="Your name" value={parentName} onChange={setParentName} placeholder="e.g. Alex" maxLength={80} autoComplete="name" enterKeyHint="next" />
              {names.map((name, index) => (
                <TextRow
                  key={index}
                  label={`Child ${index + 1}`}
                  value={name}
                  onChange={(value) => setNames((current) => current.map((item, i) => (i === index ? value : item)))}
                  placeholder="e.g. Mia"
                  maxLength={60}
                  autoComplete="off"
                  enterKeyHint="next"
                  error={Boolean(error) && index === 0 && !name.trim()}
                />
              ))}
              {names.length < 5 && (
                <li className="ui-row-item">
                  <div className="ui-row">
                    <Button kind="text" icon="plus" onClick={() => setNames((current) => [...current, ""])}>
                      Add another child
                    </Button>
                  </div>
                </li>
              )}
            </Section>
            <div className="join-actions">
              <Button block busy={joining} onClick={() => void join()}>
                {lookup.joinMode === "open" ? "Join class" : "Request to join"}
              </Button>
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <div className="join ui-root">
      <PushedNavBar title="Join a Class" onBack={onBack} />
      {body}
      {confirmCancel && (
        <Alert
          title="Cancel your request?"
          message="You can ask to join again later with the same code."
          onDismiss={() => setConfirmCancel(false)}
          actions={[
            { label: "Keep it", kind: "gray", onClick: () => setConfirmCancel(false) },
            {
              label: "Cancel request",
              kind: "danger",
              onClick: () => {
                setConfirmCancel(false);
                void cancelRequest();
              },
            },
          ]}
        />
      )}
    </div>
  );
}
