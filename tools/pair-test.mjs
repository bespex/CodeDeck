// Tests for where a session pair stands: node --experimental-strip-types --test tools/pair-test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { pairState, rolesOf } from "../src/pairState.ts";

const pair = { id: "p1", mode: "review", members: [{ id: "coder", role: "coder" }, { id: "launch-7", role: "reviewer" }] };
const session = (id, status, turnDone = null, launched = null) => ({ id, status, turnDone, place: launched ? { launched } : null });
const handover = (id, kind, stage, at, changed = at, to = "rev") => ({ id, at, kind, stage, pair: "p1", to, changed });

test("the reviewer is known by the id it was started under until it reports", () => {
  assert.deepEqual(rolesOf(pair), { coder: "coder", partner: "launch-7" });
  // Reported under its own id (Codex): found by the one in its environment
  const s = pairState(pair, [session("coder", "working"), session("codex-9", "idle", null, "launch-7")], []);
  assert.equal(s.partner?.id, "codex-9");
  assert.deepEqual(s.broken, []);
});

test("a review round, only by the button in the pair's head", () => {
  const coder = (status, done) => session("coder", status, done);
  const rev = session("rev", "idle", 5, "launch-7");
  // Started, not reported yet
  assert.equal(pairState(pair, [coder("working", null)], [], ["launch-7"]).stage, "starting");
  // The coder works, then its turn is done: review it
  assert.deepEqual([pairState(pair, [coder("working", null), rev], []).stage, pairState(pair, [coder("working", null), rev], []).next], ["coderWorking", null]);
  let s = pairState(pair, [coder("idle", 10), rev], []);
  assert.deepEqual([s.stage, s.next, s.reviewedBefore], ["ready", "review", false]);
  // Given to the running reviewer: on the clipboard until it is pasted, and the head says so
  s = pairState(pair, [coder("idle", 10), rev], [handover("r1", "review", "pasting", 11)]);
  assert.deepEqual([s.stage, s.next, s.paste?.to, s.paste?.handover.id], ["pasteReview", "copy", "partner", "r1"]);
  // Pasted: it reviews; then its findings wait for you
  assert.equal(pairState(pair, [coder("idle", 10), rev], [handover("r1", "review", "working", 11, 12)]).stage, "reviewing");
  s = pairState(pair, [coder("idle", 10), rev], [handover("r1", "review", "answered", 11, 20)]);
  assert.deepEqual([s.stage, s.next], ["answered", "result"]);
  // Handed back: the instruction waits to be pasted at the coder
  const returned = handover("r1", "review", "returned", 11, 21);
  s = pairState(pair, [coder("idle", 10), rev], [returned, handover("b1", "return", "pasting", 21, 21, "coder")]);
  assert.deepEqual([s.stage, s.next, s.paste?.to], ["pasteReturn", "copy", "coder"]);
  // Pasted, the coder works through them; its turn done: look again
  s = pairState(pair, [coder("working", null), rev], [returned, handover("b1", "return", "working", 21, 22, "coder")]);
  assert.deepEqual([s.stage, s.next], ["fixing", null]);
  s = pairState(pair, [coder("idle", 30), rev], [returned, handover("b1", "return", "answered", 21, 30, "coder")]);
  assert.equal(s.stage, "fixing", "its turn ended when the return was answered: nothing newer yet");
  s = pairState(pair, [coder("idle", 31), rev], [returned, handover("b1", "return", "answered", 21, 30, "coder")]);
  assert.deepEqual([s.stage, s.next, s.reviewedBefore], ["fixed", "recheck", true]);
  // The second look starts the round again
  s = pairState(pair, [coder("idle", 31), rev], [returned, handover("b1", "return", "answered", 21, 30, "coder"), handover("r2", "recheck", "pasting", 32)]);
  assert.deepEqual([s.stage, s.handover?.id], ["pasteReview", "r2"]);
});

test("handovers of other pairs and free ones do not count", () => {
  const other = { ...handover("x", "review", "answered", 11), pair: "p2" };
  const free = { ...handover("y", "review", "answered", 11), pair: null };
  assert.equal(pairState(pair, [session("coder", "idle", 10), session("rev", "idle", null, "launch-7")], [other, free]).stage, "ready");
});

test("a let-go review is offered again once the coder worked on", () => {
  const rev = session("rev", "idle", 5, "launch-7");
  const dropped = handover("r1", "review", "dropped", 11, 15);
  assert.deepEqual(Object.values((({ stage, next }) => ({ stage, next }))(pairState(pair, [session("coder", "idle", 12), rev], [dropped]))), ["dropped", null]);
  assert.equal(pairState(pair, [session("coder", "idle", 16), rev], [dropped]).next, "review");
});

test("a broken pair says what is wrong and offers the repair", () => {
  const ended = session("rev", "ended", 5, "launch-7");
  let s = pairState(pair, [session("coder", "idle", 10), ended], []);
  assert.deepEqual([s.broken, s.next], [["partnerEnded"], "resume"]);
  s = pairState(pair, [session("coder", "idle", 10)], []);
  assert.deepEqual([s.broken, s.next], [["partnerMissing"], null]);
  // The coder's side may be broken while the findings still wait for you
  s = pairState(pair, [session("coder", "ended", 10), session("rev", "idle", 5, "launch-7")], [handover("r1", "review", "answered", 11)]);
  assert.deepEqual([s.broken, s.next], [["coderEnded"], "result"]);
});

test("whose move it is, who is shown whole, and what went between them", () => {
  const rev = session("rev", "working", 5, "launch-7");
  // The reviewer at work: it is shown whole, the coder as a line; the request went down to it and arrived
  let s = pairState(pair, [session("coder", "idle", 10), rev], [handover("r1", "review", "working", 11, 12)]);
  assert.deepEqual([s.turn, s.focus, s.step, s.rounds, s.flow], ["partner", "partner", "review", 1, { to: "partner", what: "request", arrived: true }]);
  // Its findings wait for you: still the reviewer whole, it delivered them
  s = pairState(pair, [session("coder", "idle", 10), session("rev", "idle", 20, "launch-7")], [handover("r1", "review", "answered", 11, 20)]);
  assert.deepEqual([s.turn, s.focus, s.step], ["you", "partner", "findings"]);
  // Handed back, not pasted: the coder whole, where it is to be pasted
  s = pairState(pair, [session("coder", "idle", 10), session("rev", "idle", 20, "launch-7")], [handover("r1", "review", "returned", 11, 21), handover("b1", "return", "pasting", 21, 21, "coder")]);
  assert.deepEqual([s.turn, s.focus, s.step, s.flow], ["you", "coder", "fix", { to: "coder", what: "findings", arrived: false }]);
  // Before any review: the coder builds, nothing went between them
  s = pairState(pair, [session("coder", "working", null), rev], []);
  assert.deepEqual([s.turn, s.focus, s.step, s.rounds, s.flow], ["coder", "coder", "build", 0, null]);
});

test("the coder went on although findings were there: review again, the findings stay at hand", () => {
  const rev = session("rev", "idle", 20, "launch-7");
  const answered = handover("r1", "review", "answered", 11, 20);
  let s = pairState(pair, [session("coder", "idle", 15), rev], [answered]);
  assert.deepEqual([s.stage, s.next, s.also], ["answered", "result", null]);
  s = pairState(pair, [session("coder", "working", null), rev], [answered]);
  assert.deepEqual([s.stage, s.next], ["answered", "result"], "still at it: the findings first");
  s = pairState(pair, [session("coder", "idle", 30), rev], [answered]);
  assert.deepEqual([s.stage, s.next, s.also, s.turn, s.focus, s.reviewedBefore], ["stale", "recheck", "result", "you", "coder", true]);
});

test("a reviewer started with its first request is starting until it reports", () => {
  const s = pairState(pair, [session("coder", "idle", 10)], [handover("r1", "review", "given", 11, 11, "launch-7")], ["launch-7"]);
  assert.deepEqual([s.stage, s.turn, s.broken], ["starting", null, []]);
});
