// Tests of the Markdown a session writes, as the Conversation tab takes it apart (src/markdown.ts).
//   node --experimental-strip-types --test tools/markdown-test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksOf } from "../src/markdown.ts";

/** A list as numbers and texts, its points under each: easy to compare. */
const shape = (list) => list.items.map((i) => (i.sub ? [i.text, shape(i.sub)] : i.text));

test("points indented under a numbered step stay in it, and the numbering goes on", () => {
  const blocks = blocksOf("1. Save\n\n   * confirm\n   * commit\n\n1. Core first\n\n   * one\n\n1. Dummy\n2. Desktop");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].ordered, true);
  assert.deepEqual(shape(blocks[0]), [["Save", ["confirm", "commit"]], ["Core first", ["one"]], "Dummy", "Desktop"]);
});

test("points right under a numbered step, not indented, belong to it all the same", () => {
  const blocks = blocksOf("1. Save\n\n* confirm\n* commit\n\n2. Core");
  assert.equal(blocks.length, 1);
  assert.deepEqual(shape(blocks[0]), [["Save", ["confirm", "commit"]], "Core"]);
});

test("a list keeps the number it starts with, a wrapped line joins its item", () => {
  const [list] = blocksOf("3. three\n   still three\n4. four");
  assert.equal(list.start, 3);
  assert.deepEqual(shape(list), ["three still three", "four"]);
});

test("a list after a paragraph is a list of its own", () => {
  const blocks = blocksOf("- a\n\nSome text\n\n- b");
  assert.deepEqual(blocks.map((b) => b.kind), ["list", "text", "list"]);
});
