import { useCallback, useEffect, useState } from "react";
import { apiFetch, type ClassSummary } from "../lib/api";
import { Alert, Button, ButtonStack, EmptyState, PushedNavBar, Row, Section, SkeletonRows, TextRow } from "../ui";
import { useT } from "../lib/i18n";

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
  onCreateAccount,
  onOpenClass,
  onBack,
}: {
  code: string;
  token: string | null;
  onNeedAuth: () => void;
  onCreateAccount: () => void;
  onOpenClass: (classId: string) => void;
  onBack: () => void;
}) {
  const t = useT();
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
      setError(t("classForm.join.noName"));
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
      setError(err instanceof Error ? err.message : t("classForm.join.failed"));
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
      setError(err instanceof Error ? err.message : t("class.cancelRequest.failed"));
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
    body = <EmptyState icon="users" title={t("join.badCode.title")} message={error || t("join.badCode.message")} />;
  } else if (membership?.status === "approved") {
    body = (
      <EmptyState
        icon="check-circle"
        title={lookup.name}
        message={t("join.already")}
        actions={<Button onClick={() => onOpenClass(lookup.id)}>{t("join.openClass")}</Button>}
      />
    );
  } else if (result?.pending || membership?.status === "pending") {
    const children = names.map((name) => name.trim()).filter(Boolean);
    body = (
      <>
        <EmptyState
          icon="clock"
          title={t("classes.waitingApproval")}
          message={t("join.pending.message", { name: lookup.name })}
          actions={
            <>
              <Button kind="gray" onClick={refresh}>
                {t("class.pending.check")}
              </Button>
              <Button kind="text" destructive onClick={() => setConfirmCancel(true)}>
                {t("class.cancelRequest.action")}
              </Button>
            </>
          }
        />
        {(parentName.trim() || children.length > 0) && (
          <Section header={t("class.pending.request")} footer={error || undefined} error={Boolean(error)}>
            {parentName.trim() && <Row title={t("join.yourName")} trailing={parentName.trim()} />}
            {children.length > 0 && <Row title={t("class.pending.children", { count: children.length })} trailing={children.join(", ")} />}
          </Section>
        )}
      </>
    );
  } else if (!lookup.accepting) {
    body = <EmptyState icon="lock" title={t("join.closed.title")} message={t("join.closed.message")} />;
  } else {
    body = (
      <>
        <div className="join-card">
          <h2>{lookup.name}</h2>
          <p>{t("join.invited")}</p>
          {lookup.description && <p className="join-description">{lookup.description}</p>}
          <p className="join-mode">{lookup.joinMode === "open" ? t("join.mode.open") : t("join.mode.approve")}</p>
        </div>
        {!token ? (
          <div className="join-actions">
            <ButtonStack>
              <Button block onClick={onNeedAuth}>
                {t("join.signIn")}
              </Button>
              <Button kind="tinted" block onClick={onCreateAccount}>
                {t("account.createAccount")}
              </Button>
            </ButtonStack>
            <p className="join-note">{t("join.note")}</p>
          </div>
        ) : (
          <>
            <Section header={t("join.who")} footer={error || t("join.who.footer")} error={Boolean(error)}>
              <TextRow label={t("join.yourName")} value={parentName} onChange={setParentName} placeholder={t("join.yourName.placeholder")} maxLength={80} autoComplete="name" enterKeyHint="next" />
              {names.map((name, index) => (
                <TextRow
                  key={index}
                  label={t("join.childN", { n: index + 1 })}
                  value={name}
                  onChange={(value) => setNames((current) => current.map((item, i) => (i === index ? value : item)))}
                  placeholder={t("join.child.placeholder")}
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
                      {t("classForm.join.addChild")}
                    </Button>
                  </div>
                </li>
              )}
            </Section>
            <div className="join-actions">
              <Button block busy={joining} onClick={() => void join()}>
                {lookup.joinMode === "open" ? t("join.submit.open") : t("join.submit.approve")}
              </Button>
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <div className="join ui-root">
      <PushedNavBar title={t("join.title")} onBack={onBack} />
      {body}
      {confirmCancel && (
        <Alert
          title={t("class.cancelRequest.title")}
          message={t("class.cancelRequest.message")}
          onDismiss={() => setConfirmCancel(false)}
          actions={[
            { label: t("class.cancelRequest.keep"), kind: "gray", onClick: () => setConfirmCancel(false) },
            {
              label: t("class.cancelRequest.action"),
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
