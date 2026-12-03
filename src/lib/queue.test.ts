import assert from "node:assert/strict";
import test from "node:test";
import { queueCardSubtitle, queueCardTitle, type QueueJob } from "./queue.ts";

function job(id: string, status: string, position: number | null, isMine = false): QueueJob {
  return { id, shortUrl: id, status, stage: null, progress: 0, position, isMine, recipeId: null, createdAt: "", updatedAt: "" };
}

test("queue status card title counts running and waiting jobs (DESIGN.md 3.14)", () => {
  const jobs = [job("a", "processing", 1), job("b", "pending", 2), job("c", "pending", 3)];
  assert.equal(queueCardTitle(jobs, false), "Extracting 1 recipe · 2 waiting");
  assert.equal(queueCardTitle([job("b", "pending", 1)], false), "1 waiting");
  assert.equal(queueCardTitle(jobs, true), "Waiting for the recipe extractor");
});

test("queue status card subtitle describes the user's best place", () => {
  assert.equal(queueCardSubtitle([job("a", "processing", 1)]), "From other families");
  assert.equal(queueCardSubtitle([job("a", "processing", 1, true)]), "Yours is being extracted");
  assert.equal(queueCardSubtitle([job("a", "processing", 1), job("b", "pending", 2, true)]), "Yours is next");
  assert.equal(queueCardSubtitle([job("a", "pending", 1, true)]), "Yours is next");
  const jobs = [job("a", "processing", 1), job("b", "pending", 2), job("c", "pending", 3), job("d", "pending", 4, true)];
  assert.equal(queueCardSubtitle(jobs), "Yours is 4th in line");
  assert.equal(queueCardSubtitle([...jobs, job("e", "pending", 22, true)]), "Yours is 4th in line");
});
