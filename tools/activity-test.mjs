// Tests of what Activity works out from the journal (src/activity.ts, roadmap U11).
//
//   node --experimental-strip-types --test tools/activity-test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { asksOf, statsOf, commandOf, docsOf } from "../src/activity.ts";

const M = 60_000;
const line = (min, kind, session, more = {}) => ({ at: min * M, kind, session, ...more });

test("A request runs from the prompt to the end of its turn, with files, waiting and last words", () => {
  const lines = [
    line(0, "prompt_submitted", "a", { text: "Write the docs" }),
    line(2, "after_write", "a", { file: "docs/api.md" }),
    line(3, "waiting", "a", { about: "Bash cargo test --all" }),
    line(8, "before_write", "a"),
    line(9, "after_write", "a", { file: "docs/api.md" }),
    line(10, "turn_done", "a", { text: "Docs written." }),
  ];
  const [a] = asksOf(lines, 0, new Set());
  assert.deepEqual([a.at, a.end, a.text, a.report, a.files, a.waited, a.asked], [0, 10 * M, "Write the docs", "Docs written.", ["docs/api.md"], 5 * M, ["Bash cargo test --all"]]);
  assert.deepEqual(docsOf(a), ["docs/api.md"]);
});

test("The tool's own prompt (a background job ended) belongs to the request before it", () => {
  const lines = [
    line(0, "prompt_submitted", "a", { text: "Build it" }),
    line(5, "turn_done", "a"),
    line(20, "prompt_submitted", "a", { text: "Background task finished", taskEnded: "b1" }),
    line(22, "turn_done", "a", { text: "Built." }),
  ];
  const asks = asksOf(lines, 0, new Set());
  assert.equal(asks.length, 1);
  assert.deepEqual([asks[0].end, asks[0].report], [22 * M, "Built."]);
});

test("Newest first, across sessions; a live session's open request runs, another ends at its last event", () => {
  const lines = [
    line(0, "prompt_submitted", "a", { text: "one" }),
    line(1, "prompt_submitted", "b", { text: "two" }),
    line(4, "after_write", "a", { file: "x.rs" }),
    line(6, "after_write", "b", { file: "y.rs" }),
  ];
  const asks = asksOf(lines, 0, new Set(["b"]));
  assert.deepEqual(asks.map((a) => [a.text, a.end]), [["two", null], ["one", 4 * M]]);
});

test("Only requests since the start of the range count", () => {
  const lines = [line(0, "prompt_submitted", "a", { text: "old" }), line(1, "turn_done", "a"), line(100, "prompt_submitted", "a", { text: "new" }), line(101, "turn_done", "a")];
  assert.deepEqual(asksOf(lines, 50 * M, new Set()).map((a) => a.text), ["new"]);
});

test("Figures: worked time without waiting, parallel sessions, permissions counted by command", () => {
  const lines = [
    line(0, "prompt_submitted", "a", { text: "a1" }),
    line(2, "waiting", "a", { about: "Bash cargo test --all" }),
    line(4, "after_write", "a", { file: "x" }),
    line(10, "turn_done", "a"),
    line(5, "prompt_submitted", "b", { text: "b1" }),
    line(6, "waiting", "b", { about: "Bash cargo test" }),
    line(7, "after_write", "b", { file: "y" }),
    line(15, "turn_done", "b"),
  ];
  const asks = asksOf(lines, 0, new Set());
  const s = statsOf(asks, 0, 60 * M, 6);
  assert.equal(s.asks, 2);
  assert.equal(s.sessions, 2);
  assert.equal(s.worked, (10 - 2) * M + (10 - 1) * M);
  assert.equal(s.waited, 3 * M);
  assert.equal(s.waitedForPermission, 3 * M);
  assert.equal(s.parallel.most, 2);
  assert.ok(s.parallel.mean > 1 && s.parallel.mean < 2);
  assert.deepEqual(s.rhythm, [2, 0, 0, 0, 0, 0]);
  assert.deepEqual(s.permissions, [["cargo test", 2]]);
});

test("What a permission was for", () => {
  assert.equal(commandOf("Bash cargo test --all -- --nocapture"), "cargo test");
  assert.equal(commandOf("Bash ls"), "ls");
  assert.equal(commandOf("Write docs/api.md"), "Write");
  assert.equal(commandOf("WebFetch"), "WebFetch");
});
