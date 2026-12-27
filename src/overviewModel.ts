// The order of the sessions of all projects in the overview (docs/PROJEKTE-UND-SESSIONS.md 3). Without React and
// without the backend, so that it can be tested (tools/overview-test.mjs).

/** Where a session stands in the list: it waits for the user, works, or neither. */
export type Place = "waits" | "working" | "quiet";

export interface SessionRow<P, S> {
  project: P;
  session: S;
  place: Place;
  /** It asks: that blocks it, a finished turn does not */
  asks: boolean;
  /** Since when it waits, or when it last did something (Unix milliseconds) */
  since: number;
  /** When it started: sessions at work stay in this order, by their last sign of life they would swap places under the pointer */
  started: number;
}

const PLACES: Place[] = ["waits", "working", "quiet"];

function compare<P, S>(a: SessionRow<P, S>, b: SessionRow<P, S>): number {
  const place = PLACES.indexOf(a.place) - PLACES.indexOf(b.place);
  if (place) return place;
  if (a.place === "waits") return Number(b.asks) - Number(a.asks) || a.since - b.since;
  if (a.place === "working") return a.started - b.started;
  return b.since - a.since;
}

/** What waits first (questions before finished turns, the longest waiting on top), then what works, then the rest, latest first. */
export const byUrgency = <P, S>(rows: SessionRow<P, S>[]): { place: Place; rows: SessionRow<P, S>[] }[] => {
  const sorted = [...rows].sort(compare);
  return PLACES.map((place) => ({ place, rows: sorted.filter((r) => r.place === place) })).filter((s) => s.rows.length > 0);
};

/** The same rows per project, the projects in the order given; within a project by urgency. */
export function byProject<P, S>(rows: SessionRow<P, S>[], order: P[]): { project: P; rows: SessionRow<P, S>[] }[] {
  const sorted = [...rows].sort(compare);
  return order.map((project) => ({ project, rows: sorted.filter((r) => r.project === project) })).filter((s) => s.rows.length > 0);
}

/** The next one that waits: by urgency those one has not been at, then the one left longest ago, so that an
 *  unanswered question does not hold up the rest. `been`: the keys of those one was at, the latest last. */
export function nextWaiting<P, S>(rows: SessionRow<P, S>[], been: string[], keyOf: (row: SessionRow<P, S>) => string): SessionRow<P, S> | undefined {
  const left = (row: SessionRow<P, S>) => been.indexOf(keyOf(row));
  // The sort keeps the order of urgency among those not been at (all -1)
  return rows.filter((r) => r.place === "waits").sort(compare).sort((a, b) => left(a) - left(b))[0];
}
