/** Queue job shape from GET /api/recipes/import/queue and how a job is described (DESIGN.md 4.4). */

export type QueueJob = {
  id: string;
  url?: string;
  kind?: "text" | "link";
  textPreview?: string | null;
  shortUrl: string;
  status: string;
  stage: string | null;
  stageLabel?: string | null;
  thumbnailUrl?: string | null;
  progress: number;
  position: number | null;
  isMine: boolean;
  canRetry?: boolean;
  recipeId: string | null;
  error?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
};

export const STAGE_LABELS = ["Queued", "Fetching", "Extracting", "Saving"];

export function jobStageIndex(job: Pick<QueueJob, "status" | "stage">) {
  if (job.status === "completed") return STAGE_LABELS.length;
  switch (job.stage) {
    case "queued":
      return 0;
    case "fetching":
      return 1;
    case "extracting":
      return 2;
    case "saving":
      return 3;
    default:
      return 0;
  }
}

export function jobStatusLine(job: QueueJob) {
  const textJob = job.kind === "text";
  if (job.stageLabel) return job.stageLabel;
  if (job.status === "pending") return "Waiting for your turn";
  if (job.stage === "fetching") return textJob ? "Preparing text" : "Fetching from Instagram";
  if (job.stage === "saving") return "Saving recipe";
  return textJob ? "Normalizing recipe" : "Extracting recipe";
}

export function jobRowSubtitle(job: QueueJob) {
  const textJob = job.kind === "text";
  const position = job.position ? ` · position ${job.position}` : "";
  if (job.stageLabel) return `${job.stageLabel}${position}`;
  if (job.status === "pending") return `Waiting${position}`;
  if (job.stage === "fetching") return `${textJob ? "Preparing text" : "Fetching recipe"}${position}`;
  if (job.stage === "saving") return `Saving recipe${position}`;
  return `${textJob ? "Normalizing recipe" : "Extracting recipe"}${position}`;
}
