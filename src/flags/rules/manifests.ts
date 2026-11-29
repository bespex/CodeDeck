// Layer 1, dependencies: a table of manifest files, each with how a dependency line looks in it.
// A new package manager is one entry in MANIFESTS.

import type { Rule } from "../types.ts";
import { VERSION_LINE } from "../util.ts";

interface Manifest {
  /** The file's name at the end of its path */
  file: RegExp;
  /** Whether an added line (trimmed) adds a dependency; `hunk` is the whole hunk's text */
  dependency: (line: string, hunk: string) => boolean;
}

export const MANIFESTS: Manifest[] = [
  {
    file: /(^|\/)package\.json$/,
    dependency: (t) => {
      const m = t.match(/^"(@?[\w./-]+)"\s*:\s*"([^"]+)"/);
      return !!m && !["version", "name", "packageManager", "node"].includes(m[1]) && /^(workspace:|npm:|github:|git\+|file:|[\^~><=]*\s*\d)/.test(m[2]);
    },
  },
  {
    file: /(^|\/)Cargo\.toml$/,
    dependency: (t) => {
      const m = t.match(/^([\w-]+)\s*=\s*(.+)$/);
      return !!m && !["version", "edition", "rust-version", "name", "resolver", "license", "description"].includes(m[1]) && /^("[\^~=<>]*\d|\{.*\b(version|path|git)\s*=)/.test(m[2]);
    },
  },
  { file: /(^|\/)requirements[^/]*\.txt$/, dependency: (t) => /^[A-Za-z0-9_.[\]-]+\s*([=<>~!]=|>|<|$)/.test(t) },
  { file: /(^|\/)pyproject\.toml$/, dependency: (t) => /^"[A-Za-z0-9_.[\]-]+\s*[<>=~!]/.test(t) },
  { file: /(^|\/)go\.mod$/, dependency: (t) => /^(require\s+)?[\w.-]+\.[\w.-]+\/\S+\s+v\d/.test(t) },
  { file: /(^|\/)pom\.xml$/, dependency: (t, hunk) => /<artifactId>/.test(t) && /<dependency>/.test(hunk) },
  { file: /(^|\/)build\.gradle(\.kts)?$/, dependency: (t) => /^(implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|annotationProcessor|kapt|ksp)\b\s*[(\s]\s*["']/.test(t) },
];

export const MANIFEST = new RegExp(MANIFESTS.map((m) => m.file.source).join("|"));

export const dependencies: Rule = {
  id: "dependencies",
  layer: 1,
  about: "New dependencies in package.json, Cargo.toml, pyproject.toml, requirements, go.mod, pom.xml, build.gradle; other changes to a manifest count as build",
  file: (f, emit) => {
    const manifest = MANIFESTS.find((m) => m.file.test(f.path));
    if (!manifest) return;
    let deps = 0;
    for (const h of f.hunks) {
      const hunk = h.lines.map((l) => l.text).join("\n");
      for (const l of h.lines) {
        if (l.kind !== "add") continue;
        const t = l.text.trim();
        if (!t || t.startsWith("#") || t.startsWith("//") || !manifest.dependency(t, hunk)) continue;
        emit("dependency", f.path, { at: l, snippet: l.text });
        deps++;
      }
    }
    const real = [...f.adds, ...f.dels].filter((l) => l.text.trim() && !VERSION_LINE.test(l.text));
    if (!deps && real.length) emit("build", f.path, { at: real[0], detail: `+${f.file.added} −${f.file.removed}` });
  },
};
