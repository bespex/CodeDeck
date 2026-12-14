// Folders that hold nothing but one folder, shown as one row of the file list ("a/b/c", IntelliJ's
// "Compact middle packages"; user, 2026-12-14). Such a row stands for the last folder of the chain.
// Pure, so `tools/compact-test.mjs` tests it.

import type { Entry } from "./backend";

/** A row of the tree; `chain` holds the paths of the folders drawn before its name, outermost first. */
export type TreeEntry = Entry & { chain?: string[] };

export interface ChainFacts {
  /** What the list shows of a folder; undefined while it was not read */
  shown: (dir: string) => Entry[] | undefined;
  /** Hidden, though perhaps still shown faded: never joined, its look and its menu stay its own */
  hidden: (path: string) => boolean;
  /** Has something of its own to show (pin, repository): the chain ends with it */
  ends: (path: string) => boolean;
}

/** Links are followed, so a folder could hold itself for ever. */
const LONGEST = 20;

/**
 * The row for an entry, with the folders joined into it.
 *
 * @returns `unread`: the folder that has to be read before one knows whether the chain goes on
 */
export function compactRow(entry: Entry, facts: ChainFacts): { row: TreeEntry; unread?: string } {
  if (!entry.isDir || facts.hidden(entry.path)) return { row: entry };
  const chain: string[] = [];
  let last = entry;
  const row = (): TreeEntry => (chain.length ? { ...last, chain } : last);
  while (chain.length < LONGEST && !facts.ends(last.path)) {
    const inside = facts.shown(last.path);
    if (!inside) return { row: row(), unread: last.path };
    if (inside.length !== 1 || !inside[0].isDir || facts.hidden(inside[0].path)) break;
    chain.push(last.path);
    last = inside[0];
  }
  return { row: row() };
}

/** The path of the outermost folder of a row. */
export const topOf = (row: TreeEntry) => row.chain?.[0] ?? row.path;

/** Whether a row stands for this path: its own, or a folder joined into it. */
export const standsFor = (row: TreeEntry, path: string | null) => path !== null && (row.path === path || !!row.chain?.includes(path));
