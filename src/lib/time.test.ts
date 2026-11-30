import assert from "node:assert/strict";
import test from "node:test";
import { dayLabel, groupByDay, timeAgo } from "./time.ts";

const now = new Date(2026, 10, 30, 15, 0, 0);

test("day labels", () => {
  assert.equal(dayLabel(new Date(2026, 10, 30, 8).toISOString(), now), "Today");
  assert.equal(dayLabel(new Date(2026, 10, 29, 23).toISOString(), now), "Yesterday");
  assert.match(dayLabel(new Date(2026, 10, 12).toISOString(), now), /12/);
  assert.match(dayLabel(new Date(2025, 0, 3).toISOString(), now), /2025/);
  assert.equal(dayLabel("nonsense", now), "Earlier");
});

test("time ago", () => {
  assert.equal(timeAgo(new Date(now.getTime() - 20_000).toISOString(), now), "just now");
  assert.equal(timeAgo(new Date(now.getTime() - 5 * 60_000).toISOString(), now), "5 min ago");
  assert.equal(timeAgo(new Date(now.getTime() - 3 * 3_600_000).toISOString(), now), "3 h ago");
  assert.equal(timeAgo(new Date(now.getTime() - 2 * 86_400_000).toISOString(), now), "2 d ago");
});

test("group by day keeps order", () => {
  const items = [
    { at: new Date(2026, 10, 30, 9).toISOString() },
    { at: new Date(2026, 10, 30, 7).toISOString() },
    { at: new Date(2026, 10, 29, 7).toISOString() },
  ];
  const groups = groupByDay(items, (item) => item.at, now);
  assert.deepEqual(groups.map((g) => [g.label, g.items.length]), [["Today", 2], ["Yesterday", 1]]);
});
