// Files the user marked as "viewed". A mark belongs to the change as it was shown: when the
// file changes again its diff is another one and the mark is gone by itself. Viewing is a
// review aid only; it never decides what goes into a commit.

import type { FileDiff } from "./diff";
import type { ChangeScope } from "./changes";
import { store } from "./store";

const STORE_KEY = "codedeck.reviewed";
const SEEN_KEY = "codedeck.reviewed.seen";
/** Marks remembered; the oldest go first. */
const KEPT = 400;

function load<T>(key: string, fallback: T, valid: (v: unknown) => boolean): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

const loadTicked = () => new Set<string>(load<string[]>(STORE_KEY, [], Array.isArray).filter((k) => typeof k === "string"));
const loadSeen = () => new Map<string, string>(Object.entries(load<Record<string, string>>(SEEN_KEY, {}, (v) => typeof v === "object" && v !== null && !Array.isArray(v))));
let ticked = loadTicked();
// Where a file was viewed (scope and path) and the change it was viewed at. Lets a file that
// changed afterwards say so instead of only losing its mark without a word
let seen = loadSeen();
const marks = store(null);

/**
 * What another window marked meanwhile: every window of CodeDeck keeps the marks in the same storage.
 * Read again before each change, so that a window does not write its older copy over the other's.
 */
function reread() {
  ticked = loadTicked();
  seen = loadSeen();
}
window.addEventListener("storage", (e) => {
  if (e.key !== STORE_KEY && e.key !== SEEN_KEY) return;
  reread();
  marks.changed();
});

/** A short fingerprint of a text. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * What stands for one file's change: where it is and what the diff says.
 *
 * @param repo project-relative path of the repository
 * @param path repository-relative
 * @param file its diff; without one (the patch was cut off) `counts` stands in
 */
export function reviewKey(repo: string, path: string, file: FileDiff | undefined, counts = ""): string {
  const said = file ? file.hunks.map((h) => h.lines.map((l) => l.kind[0] + l.text).join("\n")).join("\n@@\n") : counts;
  return `${repo}\n${path}\n${hash(`${file?.status ?? ""}${said}`)}`;
}

/**
 * Where a file's change is looked at: the same file in the same view (uncommitted, one turn,
 * one commit). HEAD is part of it, so after a commit an earlier look does not count as
 * "changed since": the new changes are new, not a change of what was seen.
 */
export function reviewSlot(scope: ChangeScope | null, key: string): string {
  const where = scope ? `${scope.range.join(" ")}\n${scope.repo.head ?? ""}` : "";
  return `${where}\n${key.slice(0, key.lastIndexOf("\n"))}`;
}

function save() {
  ticked = new Set([...ticked].slice(-KEPT));
  seen = new Map([...seen].slice(-KEPT));
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify([...ticked]));
    localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(seen)));
  } catch {
    // Remembering across restarts is a convenience only
  }
  marks.changed();
}

/** Marks or unmarks a file's change as viewed; `slot` from `reviewSlot`. */
export function toggleReviewed(key: string, slot: string) {
  reread();
  if (ticked.delete(key)) {
    seen.delete(slot);
  } else {
    ticked.add(key);
    seen.delete(slot); // to the end: the newest stays longest
    seen.set(slot, key);
  }
  save();
}

/**
 * Marks several files' changes as viewed, or all of them as not viewed: the circle of a group, for
 * one who looked at them all at once (in Dirq, say). `files` with `key` and `slot` as above.
 */
export function setReviewed(files: { key: string; slot: string }[], on: boolean) {
  reread();
  for (const { key, slot } of files) {
    seen.delete(slot);
    if (on) {
      ticked.add(key);
      seen.set(slot, key);
    } else ticked.delete(key);
  }
  save();
}

export function useReviewed(): (key: string) => boolean {
  marks.use();
  return (key) => ticked.has(key);
}

/** Whether the file was viewed here, but its change is another one now. */
export function changedSinceViewed(key: string, slot: string): boolean {
  const then = seen.get(slot);
  return then !== undefined && then !== key && !ticked.has(key);
}
