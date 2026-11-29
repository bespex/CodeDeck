// "Look at this" in Changes (roadmap U10): what in a diff deserves a look, found by rules on the patch
// CodeDeck already has, never by understanding code. This file is the engine: it builds the context,
// runs every rule of the registry (`rules/index.ts`) with one emitter, merges and sorts. The parts and
// how to add a language, a kind or a rule: docs/PRUEFREGELN.md. Pure: no React, no backend calls,
// only `import type` from outside this folder (tools/flags-test.mjs runs it in Node without a build).

import type { DiffLine } from "../diff";
import type { Emit, Flag, FlagInput, FlagOptions, FlagResult, Rule } from "./types.ts";
import { KINDS, WEIGHTS, kindOrder } from "./kinds.ts";
import { fileContext, patchContext, readable } from "./context.ts";
import { CODE_WITHOUT_RULES } from "./languages.ts";
import { RULES } from "./rules/index.ts";
import { shorten } from "./util.ts";

export type { Flag, FlagInput, FlagOptions, FlagResult, FlagWeight, KindText, Rule } from "./types.ts";
export type { FlagKind } from "./kinds.ts";
export { KINDS, WEIGHTS, textOf } from "./kinds.ts";
export { LANGUAGES } from "./languages.ts";
export { RULES } from "./rules/index.ts";

export function flagsOf(input: FlagInput, options: FlagOptions = {}, rules: Rule[] = RULES): FlagResult {
  const out = new Map<string, Flag>();
  const emitter =
    (rule: string): Emit =>
    (kind, path, o = {}) => {
      const key = `${path}\u0000${kind}${o.separate ? `\u0000${o.detail ?? o.snippet ?? ""}` : ""}`;
      const old = out.get(key);
      if (old) {
        old.count++;
        return;
      }
      const at = o.at;
      const line = typeof at === "number" ? at : at ? (at.kind === "del" ? at.old : at.new) : undefined;
      out.set(key, {
        kind,
        weight: KINDS[kind].weight,
        rule,
        path,
        line,
        snippet: o.snippet === undefined ? undefined : shorten(o.snippet),
        count: 1,
        detail: o.detail,
        removed: typeof at === "object" && (at as DiffLine).kind === "del",
        text: o.text,
      });
    };

  const patch = patchContext(input);
  const active = rules.filter((r) => !options.off?.has(r.id));
  for (const r of active) r.patch?.(patch, emitter(r.id));
  const noRules = new Set<string>();
  for (const file of input.files) {
    if (!readable(file)) continue;
    const f = fileContext(patch, file);
    if (!f.language && CODE_WITHOUT_RULES.has(f.ext)) noRules.add(f.ext);
    for (const r of active) r.file?.(f, emitter(r.id));
  }

  const flags = [...out.values()].sort(
    (a, b) => WEIGHTS.indexOf(a.weight) - WEIGHTS.indexOf(b.weight) || kindOrder(a.kind) - kindOrder(b.kind) || a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0),
  );
  const flagged = new Set(flags.map((f) => f.path));
  const clean = input.changes.filter((c) => {
    const dir = c.status === "D" ? patch.goneDir(c.path) : undefined;
    return !flagged.has(c.path) && !(dir && flagged.has(dir));
  }).length;
  return { flags, clean, noRules: [...noRules].sort() };
}

/** What makes a flag the same one again: to remember that it was looked at or is fine as it is. */
export function flagKey(repo: string, f: Flag): string {
  return [repo, f.path, f.kind, f.snippet ?? "", f.detail ?? ""].join("\u0000");
}
