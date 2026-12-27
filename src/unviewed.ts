// How many files a session changed that nobody viewed yet, for the overview (E32): counted like the project's
// own window does (uncommitted.ts, reviewed.ts), but for a project that may have no window. Read is not checked:
// the number stays until the files are viewed there.

import { useEffect, useState } from "react";
import { projectWork, type Session } from "./backend";
import { parsePatch } from "./diff";
import { toProject } from "./history";
import { useReviewed } from "./reviewed";
import { turnPaths, turnsOf } from "./turns";
import { changeKey, writersOf } from "./uncommitted";

/** What "viewed" hangs on, for each uncommitted file of the project the session changed. */
async function keysOf(project: string, session: Session): Promise<string[]> {
  const { repos, snapshots, patches } = await projectWork(project);
  const turns = turnsOf(repos, snapshots, [session]).filter((turn) => turn.to && turn.session === session.id);
  const ended = await Promise.all(turns.map(async (turn) => ({ repo: turn.repo, session: session.id, paths: await turnPaths(turn.repo, turn.from, turn.to!, project) })));
  const writers = writersOf(repos, ended, [session]);
  return repos.flatMap((repo) => {
    const patch = patches[repo.path];
    if (!patch) return [];
    const diffs = new Map(parsePatch(patch.text).map((f) => [f.path, f]));
    // A deleted file has nothing to view, and no circle in Changes: counted, the number would never go
    return patch.changes.filter((c) => c.status !== "D" && writers.has(toProject(repo, c.path))).map((c) => changeKey(repo, c, diffs.get(c.path)));
  });
}

/** The number of files; `null` until it is known. `again`: something else that says the project changed. */
export function useUnviewed(project: string, session: Session, again: unknown): number | null {
  const [read, setRead] = useState<{ of: string; keys: string[] } | null>(null);
  const viewed = useReviewed();
  // One may have committed or edited outside meanwhile: a project without a window is not watched
  const [looked, setLooked] = useState(0);
  useEffect(() => {
    const look = () => setLooked((n) => n + 1);
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);
  // Not with every file it writes: when a turn begins and when it is over, its last snapshot taken
  const key = [session.status, session.turnDone, session.turn.map((t) => t.hash), looked, again].join("|");
  useEffect(() => {
    let alive = true;
    keysOf(project, session).then(
      (keys) => alive && setRead({ of: session.id, keys }),
      (e) => console.warn("changes of the session not read", project, e),
    );
    return () => {
      alive = false;
    };
    // `key` stands for what matters in `session`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, session.id, key]);
  return read?.of === session.id ? read.keys.filter((k) => !viewed(k)).length : null;
}
