// What is uncommitted, read once for the whole window: the working diff of every repository with
// changes, and per file what the file list, its card (Steckbrief) and Changes show of it: the diff,
// the key "viewed" hangs on (reviewed.ts), what "Look at this" found (flags/), and the sessions that
// changed it since the commit (not the turn: docs/ENTSCHLACKEN.md 3). One reader, so git is asked
// once per change and every view says the same.

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { gitWorkingDiff, onFsChanged, type Change, type Patch, type RepoStatus, type Session, type Snapshot } from "./backend";
import { parsePatch, type FileDiff } from "./diff";
import { reviewKey, reviewSlot } from "./reviewed";
import { flagsOf, type Flag, type FlagResult } from "./flags";
import { toProject } from "./history";
import { turnPaths, turnsOf, type Turn } from "./turns";
import { useGuides } from "./guides";
import { EMPTY_TREE, type ChangeScope } from "./changes";
import { onlyScratch } from "./scratch";

/** The working diff of one repository. */
interface RepoWork {
  patch: Patch | null;
  error: string | null;
  files: FileDiff[];
}

/** One uncommitted file. */
export interface FileWork {
  /** Project-relative */
  path: string;
  repo: RepoStatus;
  /** Repository-relative, as in the patch */
  inRepo: string;
  change: Change | null;
  diff: FileDiff | undefined;
  /** What "viewed" hangs on, and where (`reviewed.ts`) */
  key: string;
  slot: string;
  /** What "Look at this" found in it */
  flags: Flag[];
  /** The sessions that changed it since the commit, the first one first */
  sessions: string[];
}

export interface Uncommitted {
  /** By project-relative path of the repository */
  repos: Map<string, RepoWork>;
  /** By project-relative path */
  files: Map<string, FileWork>;
  /** The turns since the commit (`turns.ts`) */
  turns: Turn[];
  /** Sessions that changed something since the commit, in the order they first did */
  sessions: string[];
  /** What "Look at this" found, by project-relative path of the repository */
  looks: Map<string, FlagResult>;
}

const NOTHING: Uncommitted = { repos: new Map(), files: new Map(), turns: [], sessions: [], looks: new Map() };
export const UncommittedContext = createContext<Uncommitted>(NOTHING);
export const useUncommitted = () => useContext(UncommittedContext);

/** The repository a project-relative path lies in: the deepest whose folder holds it; `null` for none. */
function repoOf(repos: string[], path: string): string | null {
  let best: string | null = null;
  for (const r of repos) {
    const inside = r === "" || path === r || path.startsWith(`${r}/`);
    if (inside && (best === null || r.length > best.length)) best = r;
  }
  return best;
}

/** The scope of a repository's uncommitted changes, as Changes names it. */
export function worktreeScope(repo: RepoStatus, label = "", shown = ""): ChangeScope {
  return { repo, range: ["diff", repo.head ? "HEAD" : EMPTY_TREE], label, shown, worktree: true };
}

/** What "viewed" hangs on for one uncommitted file. */
export const changeKey = (repo: RepoStatus, change: Change, diff: FileDiff | undefined) => reviewKey(repo.path, change.path, diff, `${change.status}:${change.added}:${change.removed}`);

/** The sessions that changed each file since the commit, by project-relative path, the first one first: from
 *  what the ended turns changed (repository-relative) and what running ones wrote so far. */
export function writersOf(repos: RepoStatus[], ended: { repo: string; session: string; paths: string[] }[], sessions: Session[]): Map<string, string[]> {
  const byRepo = new Map(repos.map((r) => [r.path, r]));
  const writers = new Map<string, string[]>();
  const add = (path: string, session: string) => {
    const list = writers.get(path) ?? [];
    if (!list.includes(session)) writers.set(path, [...list, session]);
  };
  for (const e of ended) {
    const repo = byRepo.get(e.repo);
    if (repo) for (const p of e.paths) add(toProject(repo, p), e.session);
  }
  for (const s of sessions) if (s.turn.length) for (const t of s.touched) add(t.path, s.id);
  return writers;
}

/** Folders: the sessions that changed something inside, the first one first. */
export function sessionsInside(work: Uncommitted, dir: string): string[] {
  const out: string[] = [];
  for (const [path, file] of work.files) {
    if (!path.startsWith(`${dir}/`)) continue;
    for (const s of file.sessions) if (!out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * Reads what is uncommitted, again when the status, the commit or a file on disk changes (edits to
 * a file already modified change the disk only). Called once, in the project window.
 */
export function useUncommittedReader(project: string | undefined, repos: RepoStatus[], snapshots: Snapshot[], sessions: Session[]): Uncommitted {
  // A count per repository: a file saved in one repository reads only that one's diff again (six git
  // commands each), not those of every other repository with changes
  const [ticks, setTicks] = useState<Record<string, number>>({});
  const repoPaths = useRef<string[]>([]);
  repoPaths.current = repos.map((r) => r.path);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const touched = new Set<string>();
    const stop = onFsChanged((change) => {
      if (onlyScratch(change)) return;
      for (const path of change.paths) {
        const repo = repoOf(repoPaths.current, path);
        if (repo !== null) touched.add(repo);
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = [...touched];
        touched.clear();
        setTicks((old) => Object.fromEntries([...Object.entries(old), ...now.map((r) => [r, (old[r] ?? 0) + 1] as const)]));
      }, 400);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  // The diffs, each read again only when its own key changed
  const [diffs, setDiffs] = useState<Map<string, RepoWork>>(new Map());
  const asked = useRef(new Map<string, string>());
  const dirty = repos.filter((r) => r.files.length > 0);
  const keys = dirty.map((r) => [r.path, `${JSON.stringify(r.files)}:${r.head}:${ticks[r.path] ?? 0}`] as const);
  const keyText = keys.map(([p, k]) => `${p}\u0000${k}`).join("\u0001");
  useEffect(() => {
    const wanted = new Map(keys);
    // Clean again: forget it
    setDiffs((old) => (([...old.keys()].some((p) => !wanted.has(p)) ? new Map([...old].filter(([p]) => wanted.has(p))) : old)));
    for (const p of [...asked.current.keys()]) if (!wanted.has(p)) asked.current.delete(p);
    for (const [path, key] of wanted) {
      if (asked.current.get(path) === key) continue;
      asked.current.set(path, key);
      gitWorkingDiff(path)
        .then((patch) => ({ patch, error: null, files: parsePatch(patch.text) }))
        .catch((e) => ({ patch: null, error: String(e), files: [] as FileDiff[] }))
        .then((work) => {
          if (asked.current.get(path) !== key) return; // an older answer
          setDiffs((old) => new Map(old).set(path, work));
        });
    }
    // `keyText` stands for `keys`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyText]);

  // Who changed what since the commit: the ended turns (asked of git once each) and the running ones
  const turns = useMemo(() => turnsOf(repos, snapshots, sessions), [repos, snapshots, sessions]);
  const [ended, setEnded] = useState<{ repo: string; session: string; paths: string[] }[]>([]);
  const endedKey = turns.filter((t) => t.to && t.session).map((t) => `${t.repo}:${t.to}`).join();
  useEffect(() => {
    let alive = true;
    const list = turns.filter((t) => t.to && t.session);
    void Promise.all(list.map((t) => turnPaths(t.repo, t.from, t.to!).then((paths) => ({ repo: t.repo, session: t.session!, paths })))).then(
      (all) => alive && setEnded(all),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endedKey]);

  const guides = useGuides(project);
  // What depends on the diffs alone: the rules of "Look at this" and the keys of "viewed" (a hash of
  // each file's diff). Not again when only a session reports, which is often
  const perDiff = useMemo(() => {
    const byRepo = new Map(repos.map((r) => [r.path, r]));
    const files = new Map<string, Omit<FileWork, "sessions">>();
    const looks = new Map<string, FlagResult>();
    for (const [path, work] of diffs) {
      const repo = byRepo.get(path);
      if (!repo || !work.patch) continue;
      const prefix = repo.path ? `${repo.path}/` : "";
      const result = flagsOf({
        changes: work.patch.changes,
        files: work.files,
        goneDirs: work.patch.goneDirs,
        guides: guides.filter((g) => g.path.startsWith(prefix)).map((g) => ({ ...g, path: g.path.slice(prefix.length) })),
      });
      looks.set(path, result);
      const scope = worktreeScope(repo);
      const diffOf = new Map(work.files.map((f) => [f.path, f]));
      for (const change of work.patch.changes) {
        const diff = diffOf.get(change.path);
        const key = changeKey(repo, change, diff);
        const at = toProject(repo, change.path);
        files.set(at, {
          path: at,
          repo,
          inRepo: change.path,
          change,
          diff,
          key,
          slot: reviewSlot(scope, key),
          flags: result.flags.filter((f) => f.path === change.path),
        });
      }
    }
    return { files, looks };
  }, [diffs, repos, guides]);

  // Who changed each file: this follows the sessions
  return useMemo(() => {
    const writers = writersOf(repos, ended, sessions);
    const files = new Map<string, FileWork>();
    const order: string[] = [];
    for (const [at, file] of perDiff.files) {
      const sessionsHere = writers.get(at) ?? [];
      for (const s of sessionsHere) if (!order.includes(s)) order.push(s);
      files.set(at, { ...file, sessions: sessionsHere });
    }
    return { repos: diffs, files, turns, sessions: order, looks: perDiff.looks };
  }, [diffs, repos, ended, sessions, turns, perDiff]);
}
