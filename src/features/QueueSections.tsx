import { useState } from "react";
import { Button, Icon, PositionBadge, Row, Section, Sheet, Spinner, StepProgress, Thumb, YouChip } from "../ui";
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
}: {
  activeJobs: QueueJob[];
  failedJobs: QueueJob[];
  ownJob: QueueJob | null;
  onEnterManually: (job: QueueJob) => void;
  onRetryText: (job: QueueJob) => void;
}) {
  const t = useT();
  const [details, setDetails] = useState<QueueJob | null>(null);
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
          {failedJobs.map((job) => {
            const text = job.kind === "text";
            return (
              <Row
                key={job.id}
                itemId={queueRowId(job.id)}
                leading={
                  job.thumbnailUrl ? (
                    <Thumb src={job.thumbnailUrl} size={44} />
                  ) : (
                    <span className="queue-lead is-failed">
                      <Icon name="alert-circle" size={24} />
                    </span>
                  )
                }
                title={
                  <span className="queue-row-title">
                    {job.url && !text ? (
                      <a className="queue-row-url is-link" href={job.url} target="_blank" rel="noreferrer">
                        {job.shortUrl}
                      </a>
                    ) : (
                      <span className="queue-row-url">{text && job.textPreview ? `“${job.textPreview}”` : job.shortUrl}</span>
                    )}
                    {job.isMine && <YouChip />}
                  </span>
                }
                subtitle={
                  <>
                    {text ? t("queue.failed.text") : t("queue.failed.link")}
                    {(text ? job.sourceText : job.url) && (
                      <>
                        {" · "}
                        <button type="button" className="queue-details" onClick={() => setDetails(job)}>
                          {t("queue.failed.details")}
                        </button>
                      </>
                    )}
                  </>
                }
                trailing={
                  job.canRetry ? (
                    <Button kind="tinted" small onClick={() => (text ? onRetryText(job) : onEnterManually(job))}>
                      {text ? t("common.tryAgain") : t("queue.failed.enterManually")}
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </Section>
      )}

      {details && <FailureDetailsSheet job={details} onClose={() => setDetails(null)} />}
    </>
  );
}

/** What was entered and why it failed (DESIGN.md 4.4), for the people who added it and the site admin. */
function FailureDetailsSheet({ job, onClose }: { job: QueueJob; onClose: () => void }) {
  const t = useT();
  return (
    <Sheet title={t("queue.details.title")} detent="large" grouped onClose={onClose}>
      <Section header={t("queue.details.reason")} footer={formatDate(new Date(job.updatedAt), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}>
        <li className="ui-row-item">
          <p className="queue-detail-text">{failureReason(job.errorMessage) ?? t("queue.details.noReason")}</p>
        </li>
      </Section>
      {job.kind === "text" ? (
        <Section header={t("queue.details.text")}>
          <li className="ui-row-item">
            <p className="queue-detail-text">{job.sourceText}</p>
          </li>
        </Section>
      ) : (
        <Section header={t("queue.details.link")}>
          <Row title={job.shortUrl} href={job.url} external />
        </Section>
      )}
    </Sheet>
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
