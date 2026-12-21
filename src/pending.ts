// Sessions CodeDeck started in tmux that have not reported yet. A tool that asks something first
// (whether to trust the folder) says nothing until it is answered; without these rows such a
// session would be running, and nobody could see it or answer it.

import { useEffect, useRef, useState } from "react";
import { onSessionsStarted, pendingSessions, type PendingSession } from "./backend";

/** How long a fresh session counts as starting. A tool that has not reported by then most
 *  likely waits for an answer (it usually reports within a few seconds). */
const STARTING_FOR = 20_000;

/** A pending session, and whether it probably waits for an answer rather than still starting. */
export type Pending = PendingSession & { waits: boolean };

type Known = { id: string; last: number; place?: { launched?: string | null } | null }[];

/** Not heard of since its tmux session began (matching either its own id or the launch id it was started with). */
const silent = (p: PendingSession, known: Known) => !known.some((k) => (k.id === p.id || k.place?.launched === p.id) && k.last >= p.since);

/** The pending sessions of a project, asked of tmux when a session was started anywhere, when the
 *  window gets the focus, and then every few seconds for as long as one is still silent (it leaves
 *  the list by itself once it reports). Without a silent one nobody asks: most of the time there is none.
 *  `known` are the sessions already listed: one heard of since its tmux session began is no longer
 *  pending even before tmux is asked again, so it never shows twice, and a change among them asks
 *  again at once. Heard of since, not just known: a continued conversation keeps its id, and while
 *  its new process waits for an answer the card is still the ended one. */
export function usePending(project: string | undefined, known: Known, every = 3000): Pending[] {
  const [list, setList] = useState<PendingSession[]>([]);
  // Moves on with every look, so that "starting" turns into "waits" in time
  const [now, setNow] = useState(() => Date.now());
  const knownKey = known.map((k) => k.id).join("\n");
  const latest = useRef(known);
  latest.current = known;
  useEffect(() => {
    if (!project) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      void pendingSessions(project)
        .then((l) => {
          if (!alive) return;
          setList((old) => (JSON.stringify(old) === JSON.stringify(l) ? old : l));
          clearTimeout(timer);
          if (l.some((p) => silent(p, latest.current))) {
            setNow(Date.now());
            timer = setTimeout(load, every);
          }
        })
        .catch(() => {});
    load();
    const stop = onSessionsStarted(load);
    // One started by another CodeDeck (or by hand, in a session of ours) tells nobody
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("focus", load);
      stop();
    };
  }, [project, every, knownKey]);
  return list.filter((p) => silent(p, known)).map((p) => ({ ...p, waits: !p.ready && now - p.since > STARTING_FOR }));
}
