import { useId, useState } from "react";
import { Button, Icon, PositionBadge, Row, Section, Spinner, StepProgress, Thumb, YouChip } from "../ui";
import {
  failureReason,
  jobRowSubtitle,
  jobStageIndex,
  jobStatusLine,
  queueCardSubtitle,
  queueCardTitle,
  stageLabels,
  type QueueJob,
} from "../lib/queue";
import { formatDate, useT } from "../lib/i18n";

/** DOM id of a queue row, so the Add sheet can scroll to a job (DESIGN.md 4.5, "already queued"). */
export function queueRowId(jobId: string) {
  return `queue-job-${jobId}`;
}

/**
 * The queue (DESIGN.md 4.4): sections inside the Add Recipe sheet, under the extractor status.
 * Completed jobs are never listed; App toasts them. With nothing active or failed, nothing shows.
 */
export function QueueSections({
  activeJobs,
  failedJobs,
  ownJob,
  onEnterManually,
  onRetryText,
  onDismiss,
}: {
  activeJobs: QueueJob[];
  failedJobs: QueueJob[];
  ownJob: QueueJob | null;
  onEnterManually: (job: QueueJob) => void;
  onRetryText: (job: QueueJob) => void;
  /** Hides the failure for this person only; missing when signed out. */
  onDismiss?: (job: QueueJob) => Promise<void>;
}) {
  const t = useT();
  return (
    <>
      {ownJob && (
        <Section header={t("queue.own.header")} footer={t("queue.own.footer")}>
          <li className="ui-row-item">
            <div className="queue-own" role="status" aria-live="polite">
              <div className="queue-own-top">
                <span className="queue-own-url">{ownJob.kind === "text" && ownJob.textPreview ? `“${ownJob.textPreview}”` : ownJob.shortUrl}</span>
                {ownJob.position != null && <PositionBadge position={ownJob.position} />}
              </div>
              <span className="queue-own-status">
                {jobStatusLine(ownJob)}
                {ownJob.status === "processing" && ownJob.progress != null ? ` · ${Math.round(ownJob.progress)}%` : ""}
              </span>
              <StepProgress steps={stageLabels()} current={jobStageIndex(ownJob)} />
            </div>
          </li>
        </Section>
      )}

      {activeJobs.length > 0 && (
        <Section header={t("queue.inQueue")}>
          {activeJobs.map((job) => (
            <Row
              key={job.id}
              itemId={queueRowId(job.id)}
              leading={
                job.status === "processing" ? (
                  <span className="queue-lead">
                    <Spinner size={22} label={t("queue.running")} />
                  </span>
                ) : (
                  <span className="queue-lead is-waiting">
                    <Icon name="clock" size={24} />
                  </span>
                )
              }
              title={
                <span className="queue-row-title">
                  <span className="queue-row-url">{job.shortUrl}</span>
                  {job.isMine && <YouChip />}
                </span>
              }
              subtitle={jobRowSubtitle(job)}
            />
          ))}
        </Section>
      )}

      {failedJobs.length > 0 && (
        <Section header={t("queue.failed.header")}>
          {failedJobs.map((job) => (
            <FailedJob key={job.id} job={job} onEnterManually={onEnterManually} onRetryText={onRetryText} onDismiss={onDismiss} />
          ))}
        </Section>
      )}
    </>
  );
}

/** Longer typed recipes start collapsed, so one failure doesn't fill the page. */
function isLongText(text: string) {
  return text.length > 480 || text.split("\n").length > 12;
}

/**
 * A failed job (DESIGN.md 4.4): why it failed and everything that was entered, right on the card, for
 * the people who added it and the site admin. Others see only the short link or "Pasted recipe".
 */
function FailedJob({
  job,
  onEnterManually,
  onRetryText,
  onDismiss,
}: {
  job: QueueJob;
  onEnterManually: (job: QueueJob) => void;
  onRetryText: (job: QueueJob) => void;
  /** Hides the failure for this person only; missing when signed out. */
  onDismiss?: (job: QueueJob) => Promise<void>;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const textId = useId();
  const text = job.kind === "text";
  const visible = Boolean(text ? job.sourceText : job.url);
  const long = text && isLongText(job.sourceText ?? "");
  const when = formatDate(new Date(job.updatedAt), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <li className="ui-row-item" id={queueRowId(job.id)}>
      <div className="queue-failure">
        <div className="queue-failure-head">
          {job.thumbnailUrl ? (
            <Thumb src={job.thumbnailUrl} size={44} />
          ) : (
            <span className="queue-failure-icon">
              <Icon name="alert-circle" size={24} />
            </span>
          )}
          <div className="queue-failure-text">
            <span className="queue-failure-title">
              {text ? t("queue.failed.text") : t("queue.failed.link")}
              {job.isMine && <YouChip />}
            </span>
            {visible && <span className="queue-failure-reason">{failureReason(job.errorMessage) ?? t("queue.failed.noReason")}</span>}
            <span className="queue-failure-when">{when}</span>
          </div>
        </div>
        {text && job.sourceText ? (
          <p id={textId} className={`queue-failure-source${long && !expanded ? " is-clamped" : ""}`}>
            {job.sourceText}
          </p>
        ) : !text && job.url ? (
          <a className="queue-failure-link" href={job.url} target="_blank" rel="noreferrer">
            {job.shortUrl}
          </a>
        ) : (
          <span className="queue-failure-when">{job.shortUrl}</span>
        )}
        {(long || job.canRetry || onDismiss) && (
          <div className="queue-failure-actions">
            {job.canRetry && (
              <Button kind="tinted" small onClick={() => (text ? onRetryText(job) : onEnterManually(job))}>
                {text ? t("common.tryAgain") : t("queue.failed.enterManually")}
              </Button>
            )}
            {long && (
              <button type="button" className="queue-failure-more" aria-expanded={expanded} aria-controls={textId} onClick={() => setExpanded(!expanded)}>
                {expanded ? t("queue.failed.showLess") : t("queue.failed.showAll")}
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                className="queue-failure-more is-dismiss"
                disabled={dismissing}
                onClick={() => {
                  setDismissing(true);
                  void onDismiss(job).finally(() => setDismissing(false));
                }}
              >
                {t("queue.failed.dismiss")}
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Library's queue status card (DESIGN.md 3.14): shown only while jobs are active; opens the Add sheet. */
export function QueueStatusCard({
  activeJobs,
  extractorOffline,
  onOpen,
}: {
  activeJobs: QueueJob[];
  extractorOffline: boolean;
  onOpen: () => void;
}) {
  // Redraws when the language changes.
  useT();
  if (activeJobs.length === 0) return null;
  return (
    <button type="button" className="queue-card ui-press" onClick={onOpen}>
      <Spinner size={20} />
      <span className="queue-card-text" role="status">
        <span className="queue-card-title">{queueCardTitle(activeJobs, extractorOffline)}</span>
        <span className="queue-card-sub">{queueCardSubtitle(activeJobs)}</span>
      </span>
      <Icon name="chevron-right" size={14} className="queue-card-chevron" />
    </button>
  );
}
