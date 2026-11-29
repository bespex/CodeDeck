// Small helpers the rules share.

import type { DiffLine, Hunk } from "../diff";

export const ext = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

export const shorten = (text: string, max = 90) => {
  const s = text.trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Runs of removed lines followed by added ones: the lines that were replaced. */
export function runs(h: Hunk): [DiffLine[], DiffLine[]][] {
  const out: [DiffLine[], DiffLine[]][] = [];
  let dels: DiffLine[] = [];
  let adds: DiffLine[] = [];
  const flush = () => {
    if (dels.length && adds.length) out.push([dels, adds]);
    dels = [];
    adds = [];
  };
  for (const l of h.lines) {
    if (l.kind === "del") {
      if (adds.length) flush();
      dels.push(l);
    } else if (l.kind === "add") adds.push(l);
    else flush();
  }
  flush();
  return out;
}

export const added = (h: Hunk) => h.lines.filter((l) => l.kind === "add");
export const removed = (h: Hunk) => h.lines.filter((l) => l.kind === "del");

/** Normalised path: `a/./b/../c` → `a/c`. */
export function normalise(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

/** The version of the package itself: raised with every release */
export const VERSION_LINE = /^\s*"?version"?\s*[:=]\s*"[^"]*",?\s*$/;
