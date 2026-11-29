// Layer 2, code: applies the file's language pack (`languages.ts`) to its lines. Nothing in here
// knows a language; a new one needs no change here.

import type { DiffLine } from "../../diff";
import type { Rule } from "../types.ts";

export const languagePatterns: Rule = {
  id: "language",
  layer: 2,
  about: "Per language pack: tests switched off, checks switched off, debug output, placeholders, suppressed warnings, TODO in comments",
  file: (f, emit) => {
    const pack = f.language;
    if (!pack) return;
    for (const l of f.adds) {
      for (const p of pack.added) if (p.pattern.test(l.text) && !p.skip?.(f)) emit(p.kind, f.path, { at: l, snippet: l.text });
      if (pack.todo?.test(l.text)) emit("todo", f.path, { at: l, snippet: l.text });
    }
  },
};

export const commentedCode: Rule = {
  id: "commented-code",
  layer: 2,
  about: "Three or more added lines of code in line comments",
  file: (f, emit) => {
    const re = f.language?.commentedCode;
    if (!re) return;
    for (const h of f.hunks) {
      let run: DiffLine[] = [];
      const end = () => {
        if (run.length >= 3) emit("commented", f.path, { at: run[0], snippet: run[0].text, detail: String(run.length) });
        run = [];
      };
      for (const l of h.lines) {
        if (l.kind === "add" && re.test(l.text)) run.push(l);
        else end();
      }
      end();
    }
  },
};

export const testsRemoved: Rule = {
  id: "tests-removed",
  layer: 2,
  about: "Fewer test cases in a file than before",
  file: (f, emit) => {
    const re = f.language?.testCase;
    if (!re) return;
    const before = f.dels.filter((l) => re.test(l.text));
    const after = f.adds.filter((l) => re.test(l.text)).length;
    if (before.length > after) emit("tests-removed", f.path, { at: before[0], snippet: before[0].text, detail: String(before.length - after) });
  },
};
