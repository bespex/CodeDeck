// The order of the sessions in the overview (src/overviewModel.ts).
//   node --experimental-strip-types --test tools/overview-test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { lanesOf, nextWaiting, placeOf } from "../src/overviewModel.ts";

const row = (session, place, since, more = {}) => ({ project: "a", session, place, waits: false, since, started: 0, ...more });
const names = (sections) => sections.map((s) => [s.place, s.rows.map((r) => r.session)]);

test("What waits on top, the longest waiting first; done and read below it, latest first", () => {
  const rows = [row("quiet", "quiet", 9), row("read-old", "done", 2), row("new", "done", 8, { waits: true }), row("asks-new", "asks", 7, { waits: true }), row("read-new", "done", 9), row("old", "done", 1, { waits: true }), row("asks-old", "asks", 5, { waits: true })];
  assert.deepEqual(names(lanesOf(rows)), [["asks", ["asks-old", "asks-new"]], ["done", ["old", "new", "read-new", "read-old"]], ["working", []], ["quiet", ["quiet"]]]);
});

test("At work they keep the order they started in, whatever they did last; the rest is latest first", () => {
  const rows = [row("w2", "working", 100, { started: 2 }), row("w1", "working", 50, { started: 1 }), row("q-old", "quiet", 1), row("q-new", "quiet", 2)];
  assert.deepEqual(names(lanesOf(rows)), [["asks", []], ["done", []], ["working", ["w1", "w2"]], ["quiet", ["q-new", "q-old"]]]);
});

test("Done lately for an hour, not read as long as it waits; one that never finished a turn rests", () => {
  const minute = 60_000;
  const at = (s) => placeOf({ asks: false, waits: false, working: false, finished: null, ...s }, 500 * minute);
  assert.equal(at({ finished: 441 * minute }), "done");
  assert.equal(at({ finished: 439 * minute }), "quiet");
  assert.equal(at({ finished: 1 * minute, waits: true }), "done");
  assert.equal(at({}), "quiet");
  assert.equal(at({ working: true, finished: 499 * minute }), "working");
  assert.equal(at({ asks: true, waits: true, working: true }), "asks");
});

test("Next waiting: by urgency, each once, then round again; one that asks anew comes first", () => {
  const rows = [row("done", "done", 3, { waits: true }), row("ask", "asks", 5, { waits: true }), row("busy", "working", 1), row("ask2", "asks", 6, { waits: true })];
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
  assert.equal(step([...rows, row("ask", "asks", 9, { waits: true })]), "ask");
  assert.equal(nextWaiting([row("busy", "working", 1)], [], key), undefined);
});
