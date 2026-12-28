// The order of the sessions of all projects in the overview (docs/PROJEKTE-UND-SESSIONS.md 3). Without React and
// without the backend, so that it can be tested (tools/overview-test.mjs).

/** Where a session stands on the board: it asks, its turn is done lately (or not read yet), it works (or goes on by itself soon), or it rests. */
export type Place = "asks" | "done" | "working" | "quiet";

/** Finished and read, a session still counts as done lately for so long: one may go on with it. */
const LATELY_MS = 60 * 60_000;

/** `finished`: when its last turn ended, or null. One not read stays with those done lately as long as it waits (`waitsForYou`: six hours): it must not sink among those at rest. */
export function placeOf(s: { asks: boolean; waits: boolean; working: boolean; finished: number | null }, now: number): Place {
  if (s.asks) return "asks";
  if (s.waits) return "done";
  if (s.working) return "working";
  return s.finished !== null && now - s.finished < LATELY_MS ? "done" : "quiet";
}

export interface SessionRow<P, S> {
  project: P;
  session: S;
  place: Place;
  /** It asks, or its finished turn is not read yet */
  waits: boolean;
  /** Since when it waits, or when it last did something (Unix milliseconds) */
  since: number;
  /** When it started: sessions at work stay in this order, by their last sign of life they would swap places under the pointer */
  started: number;
}

const PLACES: Place[] = ["asks", "done", "working", "quiet"];

function compare<P, S>(a: SessionRow<P, S>, b: SessionRow<P, S>): number {
  const place = PLACES.indexOf(a.place) - PLACES.indexOf(b.place);
  if (place) return place;
  if (a.waits !== b.waits) return Number(b.waits) - Number(a.waits);
  if (a.waits) return a.since - b.since;
  if (a.place === "working") return a.started - b.started;
  return b.since - a.since;
}

/** The lanes of the board, always all four. What waits stands on top, the longest waiting first, so questions and
 *  finished turns not read yet; those read and those at rest latest first. */
export const lanesOf = <P, S>(rows: SessionRow<P, S>[]): { place: Place; rows: SessionRow<P, S>[] }[] => {
  const sorted = [...rows].sort(compare);
  return PLACES.map((place) => ({ place, rows: sorted.filter((r) => r.place === place) }));
};

/** The next one that waits: by urgency those one has not been at, then the one left longest ago, so that an
 *  unanswered question does not hold up the rest. `been`: the keys of those one was at, the latest last. */
export function nextWaiting<P, S>(rows: SessionRow<P, S>[], been: string[], keyOf: (row: SessionRow<P, S>) => string): SessionRow<P, S> | undefined {
  const left = (row: SessionRow<P, S>) => been.indexOf(keyOf(row));
  // The sort keeps the order of urgency among those not been at (all -1)
  return rows.filter((r) => r.waits).sort(compare).sort((a, b) => left(a) - left(b))[0];
}
