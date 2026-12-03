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

function ordinal(n: number) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

/** Title of the Library queue status card (DESIGN.md 3.14): "Extracting 1 recipe · 2 waiting". */
export function queueCardTitle(activeJobs: QueueJob[], extractorOffline: boolean) {
  if (extractorOffline) return "Waiting for the recipe extractor";
  const running = activeJobs.filter((job) => job.status === "processing").length;
  const waiting = activeJobs.length - running;
  const parts: string[] = [];
  if (running > 0) parts.push(`Extracting ${running} ${running === 1 ? "recipe" : "recipes"}`);
  if (waiting > 0) parts.push(`${waiting} waiting`);
  return parts.join(" · ");
}

/** Subtitle of the status card, from the user's best place among their own jobs. */
export function queueCardSubtitle(activeJobs: QueueJob[]) {
  const mine = activeJobs.filter((job) => job.isMine);
  if (mine.length === 0) return "From other families";
  if (mine.some((job) => job.status === "processing")) return "Yours is being extracted";
  const running = activeJobs.filter((job) => job.status === "processing").length;
  const best = Math.min(...mine.map((job) => job.position ?? Number.POSITIVE_INFINITY));
  if (!Number.isFinite(best)) return "Yours is in line";
  if (best <= running + 1) return "Yours is next";
  return `Yours is ${ordinal(best)} in line`;
}
