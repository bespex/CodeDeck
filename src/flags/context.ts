// What rules keep asking about the patch and each file, worked out once.

import type { FileDiff } from "../diff";
import type { FileContext, FlagInput, PatchContext } from "./types.ts";
import { languageOf } from "./languages.ts";
import { ext } from "./util.ts";

export const GENERATED = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|go\.sum|composer\.lock|Gemfile\.lock|bun\.lockb?)$|\.min\.(js|css)$|(^|\/)(dist|target|node_modules|vendor)\//;
export const TEST_PATH = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[^/]+$|_test\.go$|Tests?\.(java|kt)$/;
/** Where printing is the job (command line tools, scripts), not a leftover */
const PRINTS_ON_PURPOSE = /(^|\/)(tools|scripts|bin|cli|examples?)\//;

export function patchContext(input: FlagInput): PatchContext {
  const gone = input.goneDirs.map((d) => d.replace(/\/?$/, "/"));
  const vanished = new Set<string>();
  for (const c of input.changes) {
    if (c.status === "D") vanished.add(c.path);
    if (c.status === "R" && c.from) vanished.add(c.from);
  }
  const roles = new Map(input.guides.map((g) => [g.path, g.role]));
  return {
    input,
    gone,
    goneDir: (path) => gone.find((d) => path.startsWith(d)),
    vanished,
    roleOf: (path) => roles.get(path),
  };
}

/** Rules see a file only if it has lines worth reading: not deleted, binary or generated. */
export const readable = (file: FileDiff) => file.status !== "D" && !file.binary && !GENERATED.test(file.path);

export function fileContext(patch: PatchContext, file: FileDiff): FileContext {
  const lines = file.hunks.flatMap((h) => h.lines);
  const e = ext(file.path);
  const role = patch.roleOf(file.path);
  return {
    patch,
    file,
    path: file.path,
    ext: e,
    language: languageOf(e),
    role,
    planFile: role === "tasks" || role === "ideas" || role === "roadmap",
    isTest: TEST_PATH.test(file.path),
    printsOnPurpose: PRINTS_ON_PURPOSE.test(file.path),
    lines,
    adds: lines.filter((l) => l.kind === "add"),
    dels: lines.filter((l) => l.kind === "del"),
    hunks: file.hunks,
  };
}
