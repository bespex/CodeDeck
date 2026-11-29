// Layer 2, prose: what matters when you work on concepts and docs rather than code. Markdown gets
// sections, links, to-dos, placeholders and decisions; every prose file gets changed figures.
// Planning files (tasks, ideas, roadmap) are left out: their entries come and go by design.

import type { DiffLine } from "../../diff";
import type { Rule } from "../types.ts";
import { MARKDOWN, PROSE } from "../languages.ts";
import { normalise, removed, runs } from "../util.ts";

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const NUMBER = /\d+(?:[.,]\d+)*/g;
const LIST_NUMBER = /^\s*\d+[.)]\s/;
/** Only where a line starts with it, or in a comment: mentions of a TODO file are no to-dos */
const TODO = /^\s*(?:[-*]\s+)?(?:\*\*)?(TODO|FIXME|TBD)\b(?![.\w-])|<!--\s*(TODO|FIXME)\b/;
const PLACEHOLDER = /lorem ipsum|^\s*(\.\.\.|…)\s*$|\?\?\?/i;
const DECISIONS = /(entscheidung|decision|(^|\/)adr\/)/i;

const markdown = (ext: string, planFile: boolean) => MARKDOWN.has(ext) && !planFile;

export const sections: Rule = {
  id: "sections",
  layer: 2,
  about: "Markdown: a heading replaced by another is renamed, one gone without that is a removed section",
  file: (f, emit) => {
    if (!markdown(f.ext, f.planFile)) return;
    const addedHeadings = new Set(f.adds.map((l) => l.text.match(HEADING)?.[2]).filter(Boolean) as string[]);
    for (const h of f.hunks) {
      // Within a run of replaced lines the n-th removed heading became the n-th added one
      const renamed = new Map<DiffLine, string>();
      for (const [dels, adds] of runs(h)) {
        const from = dels.filter((l) => HEADING.test(l.text));
        const to = adds.filter((l) => HEADING.test(l.text));
        from.forEach((d, i) => to[i] && renamed.set(d, to[i].text.match(HEADING)![2]));
      }
      for (const l of removed(h)) {
        const name = l.text.match(HEADING)?.[2];
        if (!name || addedHeadings.has(name)) continue;
        const to = renamed.get(l);
        if (to) emit("section-renamed", f.path, { at: l, detail: `${name}\u0000${to}`, separate: true });
        else emit("section-gone", f.path, { at: l, detail: name, separate: true });
      }
    }
  },
};

export const proseMarks: Rule = {
  id: "prose-marks",
  layer: 2,
  about: "Markdown: TODO, FIXME or TBD at the start of a line, placeholders like lorem ipsum or ???",
  file: (f, emit) => {
    if (!markdown(f.ext, f.planFile)) return;
    for (const l of f.adds) {
      if (TODO.test(l.text)) emit("todo", f.path, { at: l, snippet: l.text });
      if (PLACEHOLDER.test(l.text)) emit("placeholder", f.path, { at: l, snippet: l.text });
    }
  },
};

export const decisions: Rule = {
  id: "decisions",
  layer: 2,
  about: "Markdown: lines removed from a file of decisions (a name with “decision”, “Entscheidung” or a folder adr/)",
  file: (f, emit) => {
    if (!markdown(f.ext, f.planFile) || !DECISIONS.test(f.path)) return;
    const gone = f.dels.filter((l) => l.text.trim());
    if (gone.length) emit("decision", f.path, { at: gone[0], snippet: gone[0].text, detail: String(gone.length) });
  },
};

export const deadLinks: Rule = {
  id: "dead-links",
  layer: 2,
  about: "Markdown: a relative link to a file that was deleted or moved in the same changes",
  file: (f, emit) => {
    if (!markdown(f.ext, f.planFile)) return;
    const { goneDir, vanished } = f.patch;
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : "";
    for (const l of f.lines) {
      if (l.kind === "del") continue;
      for (const m of l.text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
        const target = m[1];
        if (/^[a-z]+:/i.test(target) || target.startsWith("/")) continue;
        let resolved: string;
        try {
          resolved = normalise(dir + decodeURI(target));
        } catch {
          continue;
        }
        if (vanished.has(resolved) || goneDir(resolved + "/") || goneDir(resolved)) emit("dead-link", f.path, { at: l, snippet: l.text, detail: target, separate: true });
      }
    }
  },
};

export const figures: Rule = {
  id: "figures",
  layer: 2,
  about: "Prose (Markdown, text, reStructuredText, AsciiDoc): the same sentence with another figure; renumbered lists do not count",
  file: (f, emit) => {
    if (!PROSE.has(f.ext) || f.planFile) return;
    // The same sentence on both sides once the figures are taken out
    const skeleton = (l: DiffLine) => l.text.replace(LIST_NUMBER, "").replace(NUMBER, "#");
    for (const h of f.hunks)
      for (const [dels, adds] of runs(h)) {
        const used = new Set<DiffLine>();
        for (const d of dels) {
          const a = adds.find((x) => !used.has(x) && skeleton(x) === skeleton(d));
          if (!a) continue;
          used.add(a);
          const x = d.text.replace(LIST_NUMBER, "").match(NUMBER) ?? [];
          const y = a.text.replace(LIST_NUMBER, "").match(NUMBER) ?? [];
          const at = x.findIndex((n, i) => n !== y[i]);
          if (at >= 0) emit("number", f.path, { at: a, snippet: a.text, detail: `${x[at]}\u0000${y[at]}` });
        }
      }
  },
};
