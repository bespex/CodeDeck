// Tests of the "Look at this" rules (src/flags.ts) on small hand-written diffs.
//
//   node --experimental-strip-types --test tools/flags-test.mjs
//
// The rules are plain TypeScript with type-only imports, so Node runs them without a build.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flagsOf, KINDS, LANGUAGES, RULES } from "../src/flags/index.ts";
import { parsePatch } from "../src/diff.ts";

/** One file's part of a patch. `lines` start with " ", "+" or "-". */
function part(path, lines, status = "M") {
  const head = [`diff --git a/${path} b/${path}`];
  if (status === "A") head.push("new file mode 100644", "--- /dev/null", `+++ b/${path}`);
  else if (status === "D") head.push("deleted file mode 100644", `--- a/${path}`, "+++ /dev/null");
  else head.push(`--- a/${path}`, `+++ b/${path}`);
  const old = lines.filter((l) => l[0] !== "+").length;
  const now = lines.filter((l) => l[0] !== "-").length;
  return [...head, `@@ -1,${old} +1,${now} @@`, ...lines].join("\n");
}

/** Runs the rules on parts; changes are made from the parsed files unless given. */
function check(parts, { changes, goneDirs = [], guides = [] } = {}) {
  const files = parsePatch(parts.join("\n"));
  const made = files.map((f) => ({ path: f.path, from: f.from ?? null, status: f.status, similarity: null, oldMode: f.status === "A" ? "000000" : "100644", newMode: f.status === "D" ? "000000" : "100644", added: f.added, removed: f.removed }));
  return flagsOf({ changes: changes ?? made, files, goneDirs, guides });
}

const kinds = (r) => r.flags.map((f) => `${f.kind}:${f.path}`);

test("Rust: ignored test, dbg!, todo!, removed tests", () => {
  const r = check([
    part("src/lib.rs", [" fn a() {", "+    dbg!(&key);", "+    todo!()", " }"]),
    part("tests/limit.rs", ["-#[test]", "-fn old() {}", " #[test]", "+#[ignore]", " fn kept() {}"]),
  ]);
  assert.deepEqual(kinds(r).sort(), ["debug:src/lib.rs", "placeholder:src/lib.rs", "test-off:tests/limit.rs", "tests-removed:tests/limit.rs"].sort());
  assert.equal(r.flags.find((f) => f.kind === "test-off").line, 2);
});

test("JS/TS: console.log in the app, not in tools; .only and @ts-ignore", () => {
  const r = check([
    part("src/app.ts", ["+console.log(x);", "+// @ts-ignore", " const y = 1;"]),
    part("tools/shot.mjs", ["+console.log('saved');"]),
    part("src/a.test.ts", ["+it.only('works', () => {});", "+console.log(1);"]),
  ]);
  assert.deepEqual(kinds(r).sort(), ["check-off:src/app.ts", "debug:src/app.ts", "test-only:src/a.test.ts"].sort());
});

test("Java and Kotlin: disabled tests and printing", () => {
  const r = check([
    part("src/test/java/LimitTest.java", ["+    @Disabled", "     @Test", "     void limits() {}"]),
    part("src/main/java/Limit.java", ["+        System.out.println(key);", "+        e.printStackTrace();"]),
    part("src/main/kotlin/App.kt", ["+    println(\"here\")"]),
    part("src/test/kotlin/AppTest.kt", ["+    @Ignore"]),
  ]);
  assert.deepEqual(kinds(r).sort(), ["debug:src/main/java/Limit.java", "debug:src/main/kotlin/App.kt", "test-off:src/test/java/LimitTest.java", "test-off:src/test/kotlin/AppTest.kt"].sort());
  assert.equal(r.flags.find((f) => f.path === "src/main/java/Limit.java").count, 2);
});

test("Markdown: section gone, renamed, number changed, renumbered list is fine", () => {
  const r = check([
    part("docs/concept.md", [
      "-## Privacy",
      "-Data stays for 14 days.",
      "+Data stays for 30 days.",
      "-## Old name",
      "+## New name",
      "-1. first",
      "+2. first",
      "+TODO: write the summary",
    ]),
  ]);
  const gone = r.flags.find((f) => f.kind === "section-gone");
  assert.equal(gone?.detail, "Privacy");
  assert.equal(r.flags.find((f) => f.kind === "section-renamed")?.detail, "Old name\u0000New name");
  const numbers = r.flags.filter((f) => f.kind === "number");
  assert.equal(numbers.length, 1);
  assert.equal(numbers[0].detail, "14\u000030");
  assert.ok(r.flags.some((f) => f.kind === "todo"));
});

test("Markdown: link to a deleted file", () => {
  const r = check([part("docs/old.md", ["-gone"], "D"), part("README.md", [" See [the old page](docs/old.md#top)."])]);
  assert.ok(r.flags.some((f) => f.kind === "dead-link" && f.path === "README.md" && f.detail === "docs/old.md"));
});

test("Secrets are found and masked", () => {
  const r = check([part("src/config.rs", ['+const API_KEY: &str = "sk-live-abcdefghijklmnopqrstuvwxyz";', '+let password = std::env::var("PW");'])]);
  const s = r.flags.filter((f) => f.kind === "secret");
  assert.equal(s.length, 1);
  assert.ok(!s[0].snippet.includes("abcdefghijklmnop"), s[0].snippet);
});

test("Manifests: a new dependency, not a version bump; scripts are build", () => {
  const r = check([
    part("Cargo.toml", ['-version = "0.4.17"', '+version = "0.4.18"', '+edition = "2024"', ' [dependencies]', '+governor = "0.6"']),
    part("package.json", ['-  "version": "0.4.17",', '+  "version": "0.4.18",', '+    "left-pad": "^1.3.0",']),
    part("web/package.json", ['+    "dev": "vite --port 5391",']),
  ]);
  const deps = r.flags.filter((f) => f.kind === "dependency");
  assert.deepEqual(deps.map((f) => f.path).sort(), ["Cargo.toml", "package.json"]);
  assert.ok(deps.every((f) => f.count === 1));
  assert.ok(r.flags.some((f) => f.kind === "build" && f.path === "web/package.json"));
});

test("Deleted folder is one flag; a deleted test file is its own kind", () => {
  const r = check([part("docs/old/a.md", ["-a"], "D"), part("docs/old/b.md", ["-b", "-c"], "D"), part("tests/x_test.rs", ["-x"], "D")], { goneDirs: ["docs/old"] });
  assert.deepEqual(kinds(r).sort(), ["deleted-dir:docs/old/", "test-deleted:tests/x_test.rs"].sort());
  assert.equal(r.flags.find((f) => f.kind === "deleted-dir").detail, "2\u00003");
});

test("Guide files: instructions changed, step ticked off; TODO file is not a TODO", () => {
  const guides = [
    { path: "CLAUDE.md", role: "instructions" },
    { path: "ROADMAP.md", role: "roadmap" },
    { path: "TODO.md", role: "tasks" },
  ];
  const r = check(
    [
      part("CLAUDE.md", ["+- Never ask."]),
      part("ROADMAP.md", ["-- [ ] U9.1 Chips", "+- [x] U9.1 Chips", "-Status: offen", "+Status: erledigt", "-## U2: Gone"]),
      part("TODO.md", ["+- [ ] TODO: check the limits"]),
    ],
    { guides },
  );
  assert.deepEqual(kinds(r).sort(), ["guide:CLAUDE.md", "plan-done:ROADMAP.md"]);
  assert.equal(r.flags.find((f) => f.kind === "plan-done").count, 2);
});

test("TODO file: a new idea is flagged, a moved one and a task are not", () => {
  const guides = [{ path: "TODO.md", role: "tasks" }];
  assert.deepEqual(kinds(check([part("TODO.md", [" ## Ideen", "+- I4 Limits per team"])], { guides })), ["ideas:TODO.md"]);
  assert.deepEqual(kinds(check([part("TODO.md", ["+- [ ] T5 Build it", "-- I4 Limits per team", " ## Ideen", "+- I4 Limits per team, reworded"])], { guides })), []);
});

test("Roadmap: a new tick on the order line is a step marked as done; reordering is not", () => {
  const guides = [{ path: "ROADMAP.md", role: "roadmap" }];
  assert.deepEqual(kinds(check([part("ROADMAP.md", ["-Reihenfolge: T1 → T2", "+Reihenfolge: T1 ✓ → T2"])], { guides })), ["plan-done:ROADMAP.md"]);
  assert.deepEqual(kinds(check([part("ROADMAP.md", ["-Reihenfolge: T1 ✓ → T2 → T3", "+Reihenfolge: T1 ✓ → T3 → T2"])], { guides })), []);
});

test("A release raising only the version is not a build change; prose mentioning TODO.md is no to-do", () => {
  const r = check([
    part("package.json", ['-  "version": "0.4.17",', '+  "version": "0.4.18",']),
    part("src-tauri/tauri.conf.json", ['-  "version": "0.4.17",', '+  "version": "0.4.18",']),
    part("docs/notes.md", ["+CodeDeck reads TODO.md and the TODO section.", "+- TODO: real one"]),
    part("src/guides.rs", ['+let text = "# TODO\\n";']),
  ]);
  assert.deepEqual(kinds(r), ["todo:docs/notes.md"]);
  assert.equal(r.flags[0].line, 2);
});

test("Executable, commented-out code, languages without rules, clean count", () => {
  const files = [
    part("scripts/release.sh", ["+echo hi"]),
    part("src/main.rs", ["+// let a = b();", "+// if a {", "+// }", " fn main() {}"]),
    part("src/tool.py", ["+print(1)"]),
    part("src/fine.rs", ["+fn fine() {}"]),
  ];
  const parsed = parsePatch(files.join("\n"));
  const changes = parsed.map((f) => ({ path: f.path, from: null, status: f.status, similarity: null, oldMode: "100644", newMode: f.path.endsWith(".sh") ? "100755" : "100644", added: f.added, removed: f.removed }));
  const r = check(files, { changes });
  assert.deepEqual(kinds(r).sort(), ["commented:src/main.rs", "executable:scripts/release.sh"].sort());
  assert.deepEqual(r.noRules, ["py", "sh"]);
  assert.equal(r.clean, 2);
});

// The architecture: registry, catalog, packs and the way to extend them (docs/PRUEFREGELN.md)

test("Every rule has its own id and says what it checks", () => {
  const ids = RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of RULES) assert.ok(r.about.length > 10 && (r.patch || r.file), r.id);
});

test("Every extension belongs to one language pack, every pattern to a known kind", () => {
  const exts = LANGUAGES.flatMap((l) => l.extensions);
  assert.equal(new Set(exts).size, exts.length);
  for (const l of LANGUAGES) for (const p of l.added) assert.ok(p.kind in KINDS, `${l.id}: ${p.kind}`);
});

test("Every kind and every rule has German words", () => {
  const de = readFileSync(new URL("../src/i18n.de.ts", import.meta.url), "utf8");
  for (const [kind, k] of Object.entries(KINDS)) for (const text of [k.reason, k.why]) assert.ok(de.includes(JSON.stringify(text) + ":"), `${kind}: ${text}`);
  // "What is checked" on the card lists every rule by its `about`
  for (const r of RULES) assert.ok(de.includes(JSON.stringify(r.about) + ":"), `${r.id}: ${r.about}`);
});

test("Rules can be switched off by id", () => {
  const parts = [part("src/lib.rs", ["+    dbg!(&key);", "+#[ignore]"])];
  assert.deepEqual(kinds(check(parts)).sort(), ["debug:src/lib.rs", "test-off:src/lib.rs"]);
  const files = parsePatch(parts.join("\n"));
  const changes = files.map((f) => ({ path: f.path, from: null, status: f.status, similarity: null, oldMode: "100644", newMode: "100644", added: f.added, removed: f.removed }));
  assert.deepEqual(flagsOf({ changes, files, goneDirs: [], guides: [] }, { off: new Set(["language"]) }).flags, []);
});

test("A rule from outside the registry runs with its own words (the shape of a user's rule)", () => {
  const unsafe = {
    id: "user:unsafe",
    layer: 2,
    about: "unsafe blocks in Rust",
    file: (f, emit) => {
      for (const l of f.adds) if (/\bunsafe\s*\{/.test(l.text)) emit("custom", f.path, { at: l, snippet: l.text, text: { reason: "unsafe", why: "Memory safety is up to you here.", ask: "Why is unsafe needed?" } });
    },
  };
  const parts = [part("src/lib.rs", ["+    unsafe { x() }"])];
  const files = parsePatch(parts.join("\n"));
  const changes = files.map((f) => ({ path: f.path, from: null, status: f.status, similarity: null, oldMode: "100644", newMode: "100644", added: f.added, removed: f.removed }));
  const r = flagsOf({ changes, files, goneDirs: [], guides: [] }, {}, [unsafe]);
  assert.equal(r.flags.length, 1);
  assert.equal(r.flags[0].rule, "user:unsafe");
  assert.equal(r.flags[0].text.reason, "unsafe");
});
