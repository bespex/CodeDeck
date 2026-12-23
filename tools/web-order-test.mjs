// Tests of the order of projects in the web view (src/web/order.ts).
//
//   node --experimental-strip-types --test tools/web-order-test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { activeProjects, projectOrder } from "../src/web/order.ts";

const NOW = 1_000 * 60_000;
const s = (name, state, minutesAgo) => ({
  state,
  worked: minutesAgo === null ? null : NOW - minutesAgo * 60_000,
  project: { path: `/p/${name}`, name },
});

test("At work or asking first, by name, then by the last work of any session", () => {
  const list = [s("old", "idle", 300), s("new", "idle", 5), s("never", "idle", null), s("zeta", "working", 1), s("asks", "asking", 200), s("old", "idle", 2)];
  assert.deepEqual(projectOrder(list, NOW), ["/p/asks", "/p/zeta", "/p/old", "/p/new", "/p/never"]);
});

test("Active is who worked within the hour, works or asks", () => {
  const list = [s("in", "idle", 59), s("out", "idle", 60), s("never", "idle", null), s("asks", "asking", 200), s("works", "working", 90)];
  assert.deepEqual([...activeProjects(list, NOW)].sort(), ["/p/asks", "/p/in", "/p/works"]);
});
