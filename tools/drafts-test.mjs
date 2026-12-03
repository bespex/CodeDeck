// Tests of drafts as units in the Workbench (src/drafts.ts, E5).
//
//   node --experimental-strip-types --test tools/drafts-test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { assetFolders, draftsOf, readableName } from "../src/drafts.ts";

const f = (path, modified = 1, size = 10) => ({ path, size, modified });

test("A folder with something to look at on its top is one draft, its subfolders are assets", () => {
  const { drafts, loose } = draftsOf([
    f(".scratch/werkbank/variante-b.html", 3),
    f(".scratch/werkbank/index.html", 2),
    f(".scratch/werkbank/Zonen.tsx", 4),
    f(".scratch/werkbank/assets/a.png", 5),
    f(".scratch/werkbank/assets/style.css", 1),
    f(".scratch/werkbank/notes.json", 1),
  ]);
  assert.equal(drafts.length, 1);
  const d = drafts[0];
  assert.deepEqual(d.entries.map((e) => e.path.split("/").pop()), ["index.html", "variante-b.html", "Zonen.tsx"]);
  assert.deepEqual(d.assets.map((e) => e.path.split("/").pop()).sort(), ["a.png", "notes.json", "style.css"]);
  assert.equal(d.modified, 5);
  assert.equal(d.size, 60);
  assert.deepEqual(assetFolders(d), ["assets/"]);
  assert.deepEqual(loose, []);
});

test("Files right in .scratch/ and folders with nothing to look at are loose", () => {
  const { drafts, loose, own } = draftsOf([
    f(".scratch/bench.py", 1),
    f(".scratch/bench/run.sh", 2),
    f(".scratch/bench/out/result.html", 3),
    f(".scratch/handovers/review-1.md", 4),
    f(".scratch/reviews/x-result.md", 5),
    f(".scratch/old-backup/index.html", 6),
    { path: ".scratch/repo.git", size: 9, modified: 7, files: 300 },
  ]);
  assert.deepEqual(drafts, []);
  // A page deep in a folder of scripts does not make it a draft: only its top counts
  assert.deepEqual(loose.map((x) => x.path), [".scratch/bench/out/result.html", ".scratch/bench/run.sh", ".scratch/bench.py"]);
  assert.deepEqual(own.map((x) => x.path), [".scratch/reviews/x-result.md", ".scratch/handovers/review-1.md"]);
});

test("Drafts come newest first; numbers in names count as numbers", () => {
  const { drafts } = draftsOf([f(".scratch/a/v10.md", 1), f(".scratch/a/v2.md", 1), f(".scratch/b/shot.png", 9)]);
  assert.deepEqual(drafts.map((d) => d.name), ["b", "a"]);
  assert.deepEqual(drafts[1].entries.map((e) => e.path.split("/").pop()), ["v2.md", "v10.md"]);
});

test("A folder's name reads as words when the content has no title", () => {
  assert.equal(readableName("werkbank-neu_2"), "Werkbank neu 2");
  assert.equal(readableName("ui"), "Ui");
});

test("A draft is suggested to docs/ or design/ by its first entry; folders come from the files", async () => {
  const { suggestedDir, foldersOf } = await import("../src/drafts.ts");
  const draft = (name) => draftsOf([f(`.scratch/x/${name}`)]).drafts[0];
  assert.equal(suggestedDir(draft("plan.md")), "docs");
  assert.equal(suggestedDir(draft("index.html")), "design");
  assert.equal(suggestedDir(draft("data.csv")), "");
  assert.deepEqual(foldersOf(["src/a/b.rs", "src/c.rs", "README.md", ".scratch/x/y.md", ".git/HEAD", "docs/a.md"]), ["docs", "src", "src/a"]);
});
