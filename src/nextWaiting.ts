// Ctrl+. goes to the next session that waits for you, of any project (E32): in the overview on in its list, in a
// project window to that session, in its project. One key to work off what waits, wherever one is.

import { useEffect, useRef } from "react";
import type { OverviewProject, Session } from "./backend";
import { nextWaiting, type SessionRow } from "./overviewModel";

type Row = SessionRow<OverviewProject, Session>;

// Those one has been at, the latest last: for the life of the window. With when each began to wait, so
// that one that asks anew is a new one
let been: string[] = [];
const keyOf = (row: Row) => `${row.session.id} ${row.since}`;
const visit = (row: Row) => void (been = [...been.filter((k) => k !== keyOf(row)), keyOf(row)].slice(-200));

/** `rows`: the sessions now; `current`: the one being looked at. Off while something lies over the caller. Gives
 *  back the step itself, for a button. */
export function useNextWaiting(rows: () => Row[], current: string | null, go: (row: Row) => void, on = true): () => void {
  const latest = useRef({ rows, current, go });
  latest.current = { rows, current, go };
  const step = useRef(() => {
    const { rows, current, go } = latest.current;
    const all = rows();
    const here = all.find((r) => r.session.id === current);
    if (here) visit(here);
    const next = nextWaiting(all, been, keyOf);
    if (!next) return;
    visit(next);
    go(next);
  }).current;
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key !== ".") return;
      // Also with nothing waiting: the web view would offer its emoji there
      e.preventDefault();
      if (e.repeat || document.querySelector("[role=dialog][aria-modal]")) return;
      step();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
  return step;
}
