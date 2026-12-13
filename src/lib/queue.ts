/** Queue job shape from GET /api/recipes/import/queue and how a job is described (DESIGN.md 4.4). */
import { serverText, t, type MessageKey } from "./i18n.ts";

export type QueueJob = {
  id: string;
  url?: string;
  kind?: "text" | "link";
  textPreview?: string | null;
  /** The whole typed recipe: only for the people who added it and the site admin. */
  sourceText?: string | null;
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

const STAGE_KEYS: MessageKey[] = ["queue.stage.queued", "queue.stage.fetching", "queue.stage.extracting", "queue.stage.saving"];

/** The four steps of an import, in the current language. */
export function stageLabels() {
  return STAGE_KEYS.map((key) => t(key));
}

/**
 * The extractor's own step names ("Transcribing audio"…) come from the server in English; the
 * ones it uses are translated here, and anything new shows as sent.
 */
const STAGE_TEXT: Record<string, MessageKey> = {
  // server/index.js
  "waiting for the recipe extractor": "queue.card.extractorOffline",
  "fetching post": "queue.fetchingPost",
  "preparing text": "queue.preparingText",
  "normalizing recipe": "queue.normalizing",
  "extracting recipe": "queue.extracting",
  "saving recipe": "queue.saving",
  // extractor/server.py and the numbered steps of extractor/recipe_extract.py
  "starting recipe extraction": "queue.step.starting",
  "waiting in queue": "queue.step.waitingInQueue",
  "fetching post metadata": "queue.step.metadata",
  "downloading media": "queue.step.downloading",
  "transcribing audio": "queue.step.transcribing",
  "reading on-screen text": "queue.step.onScreenText",
  "generating thumbnail": "queue.step.thumbnail",
  "collected context ready": "queue.step.contextReady",
  "validating recipe json": "queue.step.validating",
  "normalizing pasted recipe": "queue.normalizing",
  "translating recipe": "queue.step.translating",
};

/** "Transcribing audio (faster-whisper: medium)" → "Transcrevendo o áudio". */
export function stageText(label: string) {
  const plain = label.replace(/\s*\(.*\)\s*$/, "").replace(/[.…]+$/, "").trim().toLowerCase();
  const key = STAGE_TEXT[plain];
  return key ? t(key) : label;
}

/** Why a job failed, without the "Extraction failed:" in front; null when the server kept no reason. */
export function failureReason(errorMessage: string | null | undefined) {
  const reason = (errorMessage ?? "").replace(/^Extraction failed:\s*/, "").trim();
  return reason ? serverText(reason) : null;
}

export function jobStageIndex(job: Pick<QueueJob, "status" | "stage">) {
  if (job.status === "completed") return STAGE_KEYS.length;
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
  if (job.stageLabel) return stageText(job.stageLabel);
  if (job.status === "pending") return t("queue.waitingTurn");
  if (job.stage === "fetching") return textJob ? t("queue.preparingText") : t("queue.fetchingPost");
  if (job.stage === "saving") return t("queue.saving");
  return textJob ? t("queue.normalizing") : t("queue.extracting");
}

export function jobRowSubtitle(job: QueueJob) {
  const textJob = job.kind === "text";
  const state = job.stageLabel
    ? stageText(job.stageLabel)
    : job.status === "pending"
      ? t("queue.waiting")
      : job.stage === "fetching"
        ? textJob ? t("queue.preparingText") : t("queue.fetchingRecipe")
        : job.stage === "saving"
          ? t("queue.saving")
          : textJob ? t("queue.normalizing") : t("queue.extracting");
  return job.position ? t("queue.withPosition", { state, position: job.position }) : state;
}

/** Title of the Library queue status card (DESIGN.md 3.14): "Extracting 1 recipe · 2 waiting". */
export function queueCardTitle(activeJobs: QueueJob[], extractorOffline: boolean) {
  if (extractorOffline) return t("queue.card.extractorOffline");
  const running = activeJobs.filter((job) => job.status === "processing").length;
  const waiting = activeJobs.length - running;
  const parts: string[] = [];
  if (running > 0) parts.push(t("queue.card.running", { count: running }));
  if (waiting > 0) parts.push(t("queue.card.waiting", { count: waiting }));
  return parts.join(" · ");
}

/** Subtitle of the status card, from the user's best place among their own jobs. */
export function queueCardSubtitle(activeJobs: QueueJob[]) {
  const mine = activeJobs.filter((job) => job.isMine);
  if (mine.length === 0) return t("queue.card.others");
  if (mine.some((job) => job.status === "processing")) return t("queue.card.yoursExtracting");
  const running = activeJobs.filter((job) => job.status === "processing").length;
  const best = Math.min(...mine.map((job) => job.position ?? Number.POSITIVE_INFINITY));
  if (!Number.isFinite(best)) return t("queue.card.yoursInLine");
  if (best <= running + 1) return t("queue.card.yoursNext");
  return t("queue.card.yoursPlace", { place: best });
}
