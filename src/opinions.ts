// The findings of second opinions at the files they name (E7, T31; docs/ENTSCHLACKEN.md 7): read once
// per window from the reports of the reviews whose result is there and not let go, newest first, and
// looked up by a file's project-relative path in Changes and the file card.

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { sessionReport, type AssistantState, type RepoStatus, type Session } from "./backend";
import { repoOf } from "./components/FileCard";
import { takerOf } from "./review";
import { parseReview, type Finding } from "./reviewResult";

/** A finding with the review it comes from. */
export interface Placed extends Finding {
  /** The reviewer's session, for its name and its result dialog */
  reviewer: Session;
  /** When its review answered (ms) */
  at: number;
}

export interface Opinions {
  /** The findings at a file, the heaviest first; their `path` is the project-relative one asked for */
  of: (path: string) => Placed[];
}

const NONE: Opinions = { of: () => [] };
export const OpinionsContext = createContext<Opinions>(NONE);
export const useOpinions = () => useContext(OpinionsContext);

/** How long a review's findings stand at the files: after that the work has moved on. */
const KEEP_MS = 2 * 86_400_000;
const ORDER = { must: 0, should: 1, could: 2 } as const;

/** Reads the findings of the project's recent reviews, again when one of them answers. */
export function useOpinionsReader(project: string | undefined, state: AssistantState, repos: RepoStatus[]): Opinions {
  const [found, setFound] = useState<Placed[]>([]);
  // Looked at again every hour, so findings go after two days also in a window left alone
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 3_600_000);
    return () => window.clearInterval(timer);
  }, []);
  const reviews = state.handovers
    .filter((h) => h.role === "reviewer" && (h.stage === "answered" || h.stage === "returned") && now - h.changed < KEEP_MS)
    .flatMap((h) => {
      const reviewer = takerOf(h, state.sessions);
      return reviewer ? [{ reviewer, at: h.changed, key: `${reviewer.id}:${reviewer.turnDone ?? 0}` }] : [];
    });
  // Asked again only when a review answers or goes: the state changes at every hook event
  const key = reviews.map((r) => r.key).join(",");
  useEffect(() => {
    if (!project || !reviews.length) return setFound([]);
    let alive = true;
    void Promise.all(
      reviews.map(({ reviewer, at }) =>
        sessionReport(project, reviewer.id)
          .then((text) => (text ? parseReview(text).findings.filter((f) => f.path).map((f) => ({ ...f, reviewer, at })) : []))
          .catch(() => [] as Placed[]),
      ),
    ).then((all) => alive && setFound(all.flat()));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, key]);
  // One object until the findings change: every file row reads it from the context
  return useMemo(() => ({
    of: (path: string) => {
      // A reviewer writes paths as git shows them: relative to the repository, which in a nested
      // repository (or a project inside a bigger one) is not the project's path
      const inRepo = repoOf(repos, path)?.inRepo;
      return found
        .filter((f) => f.at > now - KEEP_MS && (samePath(f.path!, path) || (!!inRepo && samePath(f.path!, inRepo))))
        .map((f) => ({ ...f, path }))
        .sort((a, b) => (ORDER[a.weight ?? "could"] ?? 3) - (ORDER[b.weight ?? "could"] ?? 3) || b.at - a.at);
    },
  }), [found, repos, now]);
}

/** A reviewer writes paths as it likes: `./src/a.rs`, `src/a.rs`, a trailing slash for a folder. */
function samePath(written: string, path: string): boolean {
  const clean = (p: string) => p.replace(/^\.\//, "").replace(/\/$/, "");
  return clean(written) === clean(path);
}
