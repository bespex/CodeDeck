// Tests for reading a reviewer's answer: node --experimental-strip-types --test tools/review-test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { findingOf, parseReview, weighOf } from "../src/reviewResult.ts";

// As Codex answered in the practice test (2026-11-29), wrapped lines and all
const CODEX = `## Geprüft

Ich habe den Diff der letzten Runde, suggest.rs im OTP-Modul und den Aufruf über app::mod.rs geprüft.
Der Diff ist whitespace-sauber.

## Befunde

[should] dist/app.html:1172 – Asynchrone Vorschläge können veraltet zurückkommen und neuere Ergebnisse überschreiben.
  Vor dem Übernehmen sollte geprüft werden, ob noch dieselbe Anfrage aktuell ist.

## Urteil

Die Architektur passt zum vorhandenen Aufbau; vor dem Testen sollte die UI veraltete Ergebnisse verwerfen.`;

test("reads the three parts of an answer as the brief asks for it", () => {
  const r = parseReview(CODEX);
  assert.equal(r.findings.length, 1);
  assert.deepEqual({ ...r.findings[0], text: r.findings[0].text.slice(0, 26) }, { weight: "should", path: "dist/app.html", line: 1172, section: null, text: "Asynchrone Vorschläge könn" });
  assert.match(r.findings[0].text, /dieselbe Anfrage aktuell ist\.$/);
  assert.match(r.checked, /^Ich habe den Diff/);
  assert.match(r.verdict, /^Die Architektur passt/);
});

test("is lenient with weights, places and lists", () => {
  assert.deepEqual(findingOf("- [muss] src/a.rs:12-14 – kaputt"), { weight: "must", path: "src/a.rs", line: 12, section: null, text: "kaputt" });
  assert.deepEqual(findingOf("1. **could** `src/b.ts:3`: nicer name"), { weight: "could", path: "src/b.ts", line: 3, section: null, text: "nicer name" });
  assert.deepEqual(findingOf("src/c.py line 7 - off by one"), { weight: null, path: "src/c.py", line: 7, section: null, text: "off by one" });
  assert.deepEqual(findingOf("[should] No tests for the new command."), { weight: "should", path: null, line: null, section: null, text: "No tests for the new command." });
  assert.equal(findingOf("Keine weiteren Befunde."), null);
  assert.equal(findingOf(""), null);
});

test("finds findings without headings, and counts them by weight", () => {
  const r = parseReview("Looks fine.\n[must] src/x.rs:4 – panics on empty input\n[could] README.md:2 – typo");
  assert.equal(r.findings.length, 2);
  assert.equal(r.verdict, null);
  assert.deepEqual(weighOf(r.findings), { must: 1, should: 0, could: 1, other: 0 });
});

test("takes a file or a section as the place, and findings about the whole", () => {
  assert.deepEqual(findingOf("[should] src/bridge.rs – mixes two concerns"), { weight: "should", path: "src/bridge.rs", line: null, section: null, text: "mixes two concerns" });
  assert.deepEqual(findingOf("[must] docs/KONZEPT.md#2.8 Adapter – the parts are not named"), { weight: "must", path: "docs/KONZEPT.md", line: null, section: "2.8 Adapter", text: "the parts are not named" });
  assert.deepEqual(findingOf("[sollte] Die Zuständigkeiten von Hook und Bridge sind vermischt."), { weight: "should", path: null, line: null, section: null, text: "Die Zuständigkeiten von Hook und Bridge sind vermischt." });
  // A file named in a sentence without a weight is no finding
  assert.equal(findingOf("README.md: looks fine"), null);
});

test("keeps a finding's list below it with it", () => {
  const r = parseReview("## Findings\n[should] Same pattern in 3 places:\n- src/a.rs:1\n- src/b.rs:2\n## Verdict\nok");
  assert.equal(r.findings.length, 1);
  assert.match(r.findings[0].text, /src\/b\.rs:2$/);
});
