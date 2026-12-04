// The `@ai` comments in the project's files, read again when files change, with those done since the
// commit (E6: ticked, or seen and then deleted; the backend remembers them, `markers.rs` `Tally`).
// Counted per file, folder and session as `@ai open/total`.

import { useEffect, useState } from "react";
import { findMarkers, onFsChanged, type Marker } from "./backend";

export interface Markers {
  /** `null` until read */
  markers: Marker[] | null;
  error: string | null;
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
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  // Done ones (ticked, or gone since the commit) are counted, not listed as open
  return { markers: found?.filter((m) => !m.done) ?? null, error };
}
