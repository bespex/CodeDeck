// Layer 1, files as a whole: deleted, executable, large, rewritten, build and CI. No language needed.

import type { Rule } from "../types.ts";
import { GENERATED, TEST_PATH } from "../context.ts";
import { MANIFEST } from "./manifests.ts";
import { VERSION_LINE } from "../util.ts";

export const BUILD = /(^|\/)(\.github\/workflows\/|\.gitlab-ci\.yml$|Jenkinsfile$|azure-pipelines\.yml$|\.circleci\/|Dockerfile[^/]*$|docker-compose[^/]*\.ya?ml$|compose\.ya?ml$|Makefile$|justfile$|build\.rs$|vite\.config\.[cm]?[jt]s$|webpack\.config\.[cm]?[jt]s$|tsconfig[^/]*\.json$|tauri\.conf\.json$|settings\.gradle(\.kts)?$|gradle\.properties$|gradle\/wrapper\/)/;

export const deleted: Rule = {
  id: "deleted",
  layer: 1,
  about: "Deleted files and folders (a folder is one flag); a deleted test file is its own kind",
  patch: (p, emit) => {
    for (const dir of p.gone) {
      const inside = p.input.changes.filter((c) => c.status === "D" && c.path.startsWith(dir));
      if (!inside.length) continue;
      const lines = inside.reduce((n, c) => n + (c.removed ?? 0), 0);
      emit("deleted-dir", dir, { detail: `${inside.length}\u0000${lines}` });
    }
    for (const c of p.input.changes) {
      if (c.status !== "D" || p.goneDir(c.path)) continue;
      emit(TEST_PATH.test(c.path) ? "test-deleted" : "deleted", c.path, { detail: String(c.removed ?? 0) });
    }
  },
};

export const executable: Rule = {
  id: "executable",
  layer: 1,
  about: "An existing file that may now run as a program",
  patch: (p, emit) => {
    for (const c of p.input.changes) if (c.status !== "D" && c.oldMode === "100644" && c.newMode === "100755") emit("executable", c.path);
  },
};

/** New lines in one file from which a change counts as large */
const LARGE = 400;

export const large: Rule = {
  id: "large",
  layer: 1,
  about: `${LARGE} or more new lines in one file (lock files and generated files left out)`,
  patch: (p, emit) => {
    for (const c of p.input.changes) if ((c.status === "A" || c.status === "M") && (c.added ?? 0) >= LARGE && !GENERATED.test(c.path)) emit("large", c.path, { detail: String(c.added) });
  },
};

export const rewritten: Rule = {
  id: "rewritten",
  layer: 1,
  about: "Most of a file replaced: much removed, hardly anything left standing around it",
  file: (f, emit) => {
    const { file } = f;
    const context = f.lines.filter((l) => l.kind === "context").length;
    if (file.status === "M" && file.removed >= 20 && file.added >= 10 && context <= file.removed * 0.2) emit("rewritten", f.path, { at: f.adds[0], detail: `−${file.removed} +${file.added}` });
  },
};

export const build: Rule = {
  id: "build",
  layer: 1,
  about: "Build and CI files changed (workflows, Dockerfile, Makefile, build configs); a release raising only the version does not count",
  patch: (p, emit) => {
    // A build file without a diff of its own (binary, or only its mode changed)
    for (const c of p.input.changes) if (c.status !== "D" && BUILD.test(c.path) && !MANIFEST.test(c.path) && !GENERATED.test(c.path) && !p.input.files.some((f) => f.path === c.path)) emit("build", c.path);
  },
  file: (f, emit) => {
    if (!BUILD.test(f.path) || MANIFEST.test(f.path)) return;
    const real = [...f.adds, ...f.dels].filter((l) => l.text.trim() && !VERSION_LINE.test(l.text));
    if (real.length) emit("build", f.path, { at: real[0], detail: `+${f.file.added} −${f.file.removed}` });
  },
};
