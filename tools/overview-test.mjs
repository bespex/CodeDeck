// The order of the sessions in the overview (src/overviewModel.ts).
//   node --experimental-strip-types --test tools/overview-test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { byProject, byUrgency, nextWaiting } from "../src/overviewModel.ts";

const row = (session, place, since, more = {}) => ({ project: "a", session, place, asks: false, since, started: 0, ...more });
const names = (sections) => sections.map((s) => [s.place ?? s.project, s.rows.map((r) => r.session)]);

test("Waiting first: questions before finished turns, the longest waiting on top", () => {
  const rows = [row("quiet", "quiet", 9), row("done-new", "waits", 8), row("asks-new", "waits", 7, { asks: true }), row("done-old", "waits", 1), row("asks-old", "waits", 5, { asks: true })];
  assert.deepEqual(names(byUrgency(rows)), [["waits", ["asks-old", "asks-new", "done-old", "done-new"]], ["quiet", ["quiet"]]]);
});

test("At work they keep the order they started in, whatever they did last; the rest is latest first", () => {
  const rows = [row("w2", "working", 100, { started: 2 }), row("w1", "working", 50, { started: 1 }), row("q-old", "quiet", 1), row("q-new", "quiet", 2)];
  assert.deepEqual(names(byUrgency(rows)), [["working", ["w1", "w2"]], ["quiet", ["q-new", "q-old"]]]);
});

test("By project: the order of the projects, without those that have no session", () => {
  const rows = [row("a1", "quiet", 1), row("b1", "working", 1, { project: "b" }), row("a2", "waits", 1, { asks: true })];
  assert.deepEqual(names(byProject(rows, ["b", "c", "a"])), [["b", ["b1"]], ["a", ["a2", "a1"]]]);
});

test("Next waiting: by urgency, each once, then round again; one that asks anew comes first", () => {
  const rows = [row("done", "waits", 3), row("ask", "waits", 5, { asks: true }), row("busy", "working", 1), row("ask2", "waits", 6, { asks: true })];
  const key = (r) => `${r.session} ${r.since}`;
  const been = [];
  const step = (now) => {
    const next = nextWaiting(now, been, key);
    if (been.includes(key(next))) been.splice(been.indexOf(key(next)), 1);
    been.push(key(next));
    return next.session;
  };
  assert.deepEqual([step(rows), step(rows), step(rows), step(rows)], ["ask", "ask2", "done", "ask"]);
  // Read, a finished one waits no longer: on to the others, not back to the first again and again
  assert.equal(step(rows.filter((r) => r.session !== "done")), "ask2");
  assert.equal(step([...rows, row("ask", "waits", 9, { asks: true })]), "ask");
  assert.equal(nextWaiting([row("busy", "working", 1)], [], key), undefined);
});
