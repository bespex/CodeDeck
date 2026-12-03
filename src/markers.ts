// The `@ai` comments in the project's files, read again when files change, with those done since the
// commit (E6: ticked, or seen and then deleted; the backend remembers them, `markers.rs` `Tally`).
// Counted per file, folder and session as `@ai open/total`.

import { useEffect, useState } from "react";
import { findMarkers, onFsChanged, type Marker } from "./backend";
import { plural } from "./git";
import { createPart } from "./attachments";
import { t } from "./i18n";

/** Lines move when text is edited: a comment is recognised by file and text. */
export const markerKey = (m: Marker) => `${m.path}\u0000${m.text}`;

/** The part of the attachments that hints make. */
export const MARKERS_KEY = "markers";

/** The task for the assistant, as one would write it. */
export function markerTask(markers: Marker[]): string {
  const lines = markers.map((m) => `- ${m.path}:${m.line}: ${m.text}`);
  return [
    "Work in these comments that I left for you in files of this project (lines beginning with `@ai`, or with a comment that begins with it).",
    "In Markdown, a comment like `<!-- @ai: … -->` on a line of its own is about the block that follows it (a paragraph, a list item, a table …).",
    "In HTML, such a comment is about the element whose start tag follows it (only blank space or other comments in between), also inside a line (`<li><!-- @ai: … --><p>`).",
    "Change the text around each one as it asks, then remove the comment. Leave a comment in place if you are unsure, and tell me why.",
    "",
    ...lines,
  ].join("\n");
}

function markersLabel(list: Marker[]): string {
  const files = new Set(list.map((m) => m.path)).size;
  return files > 1
    ? t("{hints} in {files}", { hints: plural(list.length, "hint"), files: plural(files, "file") })
    : t("{hints} in {path}", { hints: plural(list.length, "hint"), path: list[0]?.path ?? "" });
}

/** Hints sent with a prompt in this window, oldest first: their progress is shown until the window closes. */
let sent: Marker[] = [];
const sentListeners = new Set<() => void>();

export const markers = createPart<Marker>(MARKERS_KEY, {
  id: markerKey,
  text: markerTask,
  label: markersLabel,
  onSent: (list) => {
    const known = new Set(sent.map(markerKey));
    sent = [...sent, ...list.filter((m) => !known.has(markerKey(m)))];
    sentListeners.forEach((l) => l());
  },
});

export interface Markers {
  /** `null` until read */
  markers: Marker[] | null;
  error: string | null;
  /** Sent with a prompt in this window, oldest first */
  sent: Marker[];
  /** Of `sent`, those no longer in the files */
  done: Set<string>;
}

/** Open and all `@ai` comments of a file or folder since the commit: `@ai open/total`. */
export interface HintCount {
  open: number;
  total: number;
}

/** What the last search found, counted: per file, per session that deleted some. */
export interface HintTally {
  files: Map<string, HintCount>;
  /** Session → comments it deleted since the commit (done by it) */
  bySession: Map<string, number>;
}

// The tally of the last search of any view: the file list marks files without searching again
// (each search is a git grep in the log)
let tally: HintTally = { files: new Map(), bySession: new Map() };
let hintFiles = new Map<string, number>();
let openOnes: Marker[] = [];
const hintListeners = new Set<() => void>();
function publishHints(found: Marker[]) {
  const files = new Map<string, HintCount>();
  const bySession = new Map<string, number>();
  for (const m of found) {
    const c = files.get(m.path) ?? { open: 0, total: 0 };
    files.set(m.path, { open: c.open + (m.done ? 0 : 1), total: c.total + 1 });
    if (m.done && m.by) bySession.set(m.by, (bySession.get(m.by) ?? 0) + 1);
  }
  tally = { files, bySession };
  openOnes = found.filter((m) => !m.done);
  hintFiles = new Map([...files].filter(([, c]) => c.open > 0).map(([p, c]) => [p, c.open]));
  hintListeners.forEach((l) => l());
}

function useHintsChanged() {
  const [, redraw] = useState(0);
  useEffect(() => {
    const l = () => redraw((n) => n + 1);
    hintListeners.add(l);
    return () => void hintListeners.delete(l);
  }, []);
}

/** Project-relative path → number of open @ai comments in it (only files with some). */
export function useHintFiles(): Map<string, number> {
  useHintsChanged();
  return hintFiles;
}

/** Open and done @ai comments since the commit, per file and per session. */
export function useHintTally(): HintTally {
  useHintsChanged();
  return tally;
}

/** The open comments of a file, or of everything in a folder, as the last search found them. */
export function openHintsOf(path: string, isDir: boolean): Marker[] {
  return openOnes.filter((m) => (isDir ? path === "" || m.path.startsWith(`${path.replace(/\/$/, "")}/`) : m.path === path));
}

/** The comments of a file, or of everything in a folder. */
export function hintCountOf(files: Map<string, HintCount>, path: string, isDir: boolean): HintCount {
  if (!isDir) return files.get(path) ?? { open: 0, total: 0 };
  const sum = { open: 0, total: 0 };
  for (const [p, c] of files) {
    if (path === "" || p.startsWith(`${path}/`)) {
      sum.open += c.open;
      sum.total += c.total;
    }
  }
  return sum;
}

export function useMarkers(): Markers {
  const [found, setFound] = useState<Marker[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, redraw] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      findMarkers()
        .then((m) => (setFound(m), setError(null), publishHints(m)))
        .catch((e) => setError(String(e)));
    load();
    const stop = onFsChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(load, 600);
    });
    const listener = () => redraw((n) => n + 1);
    sentListeners.add(listener);
    return () => {
      clearTimeout(timer);
      stop();
      sentListeners.delete(listener);
    };
  }, []);

  // Done ones (ticked, or gone since the commit) are counted, not listed as open
  const openOnes = found?.filter((m) => !m.done) ?? null;
  const open = new Set((openOnes ?? []).map(markerKey));
  const done = new Set(openOnes ? sent.map(markerKey).filter((k) => !open.has(k)) : []);
  return { markers: openOnes, error, sent, done };
}
