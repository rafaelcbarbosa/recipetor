import {
  Button,
  EmptyState,
  Icon,
  PositionBadge,
  PullToRefresh,
  PushedNavBar,
  Row,
  Section,
  Spinner,
  StepProgress,
  Thumb,
  YouChip,
} from "../ui";
import { jobRowSubtitle, jobStageIndex, jobStatusLine, STAGE_LABELS, type QueueJob } from "../lib/queue";
import { pluralize } from "../lib/recipe";

/** Queue (DESIGN.md 4.4), pushed from Library. Completed jobs are never listed; App toasts them. */
export function QueueScreen({
  activeJobs,
  failedJobs,
  ownJob,
  onBack,
  onRefresh,
  onEnterManually,
  onRetryText,
}: {
  activeJobs: QueueJob[];
  failedJobs: QueueJob[];
  ownJob: QueueJob | null;
  onBack: () => void;
  onRefresh: () => Promise<unknown>;
  onEnterManually: (job: QueueJob) => void;
  onRetryText: (job: QueueJob) => void;
}) {
  const empty = activeJobs.length === 0 && failedJobs.length === 0;

  return (
    <div className="queue-screen ui-root">
      <PushedNavBar title="Queue" onBack={onBack} />
      <PullToRefresh onRefresh={onRefresh} />

      <div className="queue-summary">
        <span className="queue-summary-icon" aria-hidden="true">
          <Icon name="list-checks" size={24} />
        </span>
        <span>
          <span className="queue-summary-title">
            {activeJobs.length} {pluralize(activeJobs.length, "recipe")} in the queue
          </span>
          <span className="queue-summary-sub">Processed one at a time, in order.</span>
        </span>
      </div>

      {ownJob && (
        <Section header="Your recipe">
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
              <StepProgress steps={STAGE_LABELS} current={jobStageIndex(ownJob)} />
            </div>
          </li>
        </Section>
      )}

      {activeJobs.length > 0 && (
        <Section header="In the queue">
          {activeJobs.map((job) => (
            <Row
              key={job.id}
              leading={
                job.status === "processing" ? (
                  <span className="queue-lead">
                    <Spinner size={22} label="Running" />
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
        <Section header="Couldn’t be extracted (last 24 h)">
          {failedJobs.map((job) => {
            const text = job.kind === "text";
            return (
              <Row
                key={job.id}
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
                subtitle={text ? "Couldn’t turn this text into a recipe" : "Couldn’t read this post"}
                trailing={
                  job.canRetry ? (
                    <Button kind="tinted" small onClick={() => (text ? onRetryText(job) : onEnterManually(job))}>
                      {text ? "Try again" : "Enter manually"}
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </Section>
      )}

      {empty && <EmptyState icon="list-checks" title="The queue is empty" message="New links start right away." />}
    </div>
  );
}
