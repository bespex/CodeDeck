// Tests of the Markdown a session writes, as the Conversation tab takes it apart (src/markdown.ts).
//   node --experimental-strip-types --test tools/markdown-test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksOf, inlineOf } from "../src/markdown.ts";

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

test("a table: its head, how its columns align, and rows as wide as the head", () => {
  const [table, after] = blocksOf("| Name | Count | Note |\n|:-----|------:|:---:|\n| a | 1 | `x|y` |\n| b \\| c | 2 |\n\nAfter");
  assert.equal(table.kind, "table");
  assert.deepEqual(table.head, ["Name", "Count", "Note"]);
  assert.deepEqual(table.align, ["left", "right", "center"]);
  // A pipe in code or escaped stays in its cell; a short row is filled up
  assert.deepEqual(table.rows, [["a", "1", "`x|y`"], ["b | c", "2", ""]]);
  assert.equal(after.kind, "text");
  // Without the outer pipes too
  assert.equal(blocksOf("a | b\n--- | ---\n1 | 2")[0].kind, "table");
  // While its second line is still being written, it is a paragraph
  assert.equal(blocksOf("| a | b |")[0].kind, "text");
});

test("quotes are Markdown of their own, rules stand apart from lists", () => {
  const [quote, rule, list] = blocksOf("> **Note:** one\n> - point\n\n---\n\n* item");
  assert.equal(quote.kind, "quote");
  assert.deepEqual(quote.blocks.map((b) => b.kind), ["text", "list"]);
  assert.equal(rule.kind, "rule");
  assert.equal(list.kind, "list");
  assert.equal(blocksOf("* * *")[0].kind, "rule");
});

test("inline: links, bare addresses, emphasis, code as it is, snake_case and paths untouched", () => {
  const kinds = (text) => inlineOf(text).map((p) => (p.kind === "link" ? `link:${p.href}` : p.kind));
  assert.deepEqual(kinds("see [the docs](https://x.io/a) now"), ["text", "link:https://x.io/a", "text"]);
  assert.deepEqual(kinds("at https://x.io/a_b. Done"), ["text", "link:https://x.io/a_b", "text"]);
  assert.deepEqual(kinds("<https://x.io>"), ["link:https://x.io"]);
  assert.deepEqual(kinds("*one* and _two_ and ~~three~~ and **four**"), ["em", "text", "em", "text", "del", "text", "strong"]);
  assert.deepEqual(kinds("`a*b*c` and my_var_name"), ["code", "text"]);
  assert.equal(inlineOf("my_var_name")[0].text, "my_var_name");
  assert.equal(inlineOf("2 * 3 * 4")[0].text, "2 * 3 * 4");
  assert.equal(inlineOf("\\*not em\\*")[0].text, "*not em*");
  // Inside a link's text
  const [link] = inlineOf("[**bold** link](https://x.io)");
  assert.equal(link.parts[0].kind, "strong");
});
