// Finding files in the whole project (docs/DATEISPALTE.md, C1/C2): the search field of the file list
// looks through every file, not only the folders opened, and the filters behind its funnel narrow
// the list (docs/ENTSCHLACKEN.md 3). With a search or a filter the tree gives way to a flat list of
// what was found; "Also" only lets hidden things into tree and list.

import { baseName } from "./paths";

/** A filter: one kind of file to show; `session:<id>` for the files a session changed since the commit. */
export type Chip =
  | "changed" | "new" | "deleted" | "unviewed"
  | `session:${string}` | "nosession"
  | "hints" | "flags" | "pinned" | "guides"
  | "ignored" | "hidden";

/** The groups of the filter popup: or within a group, and between groups. */
export const CHIP_GROUPS = ["what", "by", "marked", "also"] as const;
export type ChipGroup = (typeof CHIP_GROUPS)[number];

export function groupOf(chip: Chip): ChipGroup | null {
  if (chip === "changed" || chip === "new" || chip === "deleted" || chip === "unviewed") return "what";
  if (chip.startsWith("session:") || chip === "nosession") return "by";
  if (chip === "hints" || chip === "flags" || chip === "pinned" || chip === "guides") return "marked";
  if (chip === "ignored" || chip === "hidden") return "also";
  return null; // from before (important, attached): dropped
}

/**
 * How well `path` matches `query` (lower case), higher is better; `null`: not at all. The name
 * counts more than the folders, a run of letters more than letters scattered over the path.
 */
function score(path: string, query: string): number | null {
  const lower = path.toLowerCase();
  const name = baseName(lower);
  if (name === query) return 1000;
  if (name.startsWith(query)) return 800 - name.length;
  if (name.includes(query)) return 600 - name.length;
  if (lower.includes(query)) return 400 - lower.length;
  // The letters in order, anywhere: "ratelim" finds src/middleware/rate_limit.rs
  let at = 0;
  for (const c of query) {
    if (c === " ") continue;
    at = lower.indexOf(c, at);
    if (at < 0) return null;
    at++;
  }
  return 200 - lower.length;
}

/** The paths that match, best first, at most `max`. */
export function search(paths: Iterable<string>, query: string, max = 300): string[] {
  const q = query.trim().toLowerCase();
  const found: [string, number][] = [];
  for (const p of paths) {
    const s = score(p, q);
    if (s !== null) found.push([p, s]);
  }
  return found.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([p]) => p);
}
