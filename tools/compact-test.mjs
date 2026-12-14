// Tests of folders joined into one row of the file list (src/compactTree.ts).
//
//   node --experimental-strip-types --test tools/compact-test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { compactRow, standsFor, topOf } from "../src/compactTree.ts";

const d = (path) => ({ name: path.split("/").pop(), path, isDir: true, size: 0 });
const f = (path) => ({ ...d(path), isDir: false });
const facts = (listings, { hidden = [], ends = [] } = {}) => ({
  shown: (dir) => listings[dir],
  hidden: (path) => hidden.includes(path),
  ends: (path) => ends.includes(path),
});
const deep = { a: [d("a/b")], "a/b": [d("a/b/c")], "a/b/c": [f("a/b/c/x"), f("a/b/c/y")] };

test("Folders with nothing but one folder become one row for the last of them", () => {
  const { row, unread } = compactRow(d("a"), facts(deep));
  assert.equal(row.path, "a/b/c");
  assert.equal(row.name, "c");
  assert.deepEqual(row.chain, ["a", "a/b"]);
  assert.equal(unread, undefined);
  assert.equal(topOf(row), "a");
  assert.ok(standsFor(row, "a/b") && standsFor(row, "a/b/c") && !standsFor(row, "a/b/c/x"));
});

test("A file, a second folder or nothing inside ends the chain", () => {
  for (const inside of [[f("a/x")], [d("a/b"), f("a/x")], [d("a/b"), d("a/c")], []]) {
    const { row } = compactRow(d("a"), facts({ a: inside }));
    assert.equal(row.path, "a");
    assert.equal(row.chain, undefined);
  }
  assert.equal(compactRow(f("x"), facts({})).row.path, "x");
});

test("An unread folder is named, and the chain is shown as far as it is known", () => {
  const { row, unread } = compactRow(d("a"), facts({ a: [d("a/b")] }));
  assert.equal(row.path, "a/b");
  assert.equal(unread, "a/b");
});

test("A pinned folder or a repository ends the chain, and needs no reading", () => {
  assert.equal(compactRow(d("a"), facts(deep, { ends: ["a/b"] })).row.path, "a/b");
  const { row, unread } = compactRow(d("a"), facts({}, { ends: ["a"] }));
  assert.equal(row.path, "a");
  assert.equal(unread, undefined);
});

test("Hidden folders are not joined and not read", () => {
  assert.equal(compactRow(d("a"), facts(deep, { hidden: ["a/b"] })).row.path, "a");
  assert.equal(compactRow(d("a"), facts({}, { hidden: ["a"] })).unread, undefined);
});

test("A folder that holds itself through a link comes to an end", () => {
  const { row } = compactRow(d("a"), { ...facts({}), shown: (dir) => [d(`${dir}/a`)] });
  assert.equal(row.chain.length, 20);
});
