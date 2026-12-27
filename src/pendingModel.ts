// Which started sessions are still silent. Without React, so that it can be tested (tools/talk-test.mjs).

/** What a listed session tells about itself here. */
export type Known = {
  id: string;
  last: number;
  status: string;
  alive?: boolean | null;
  capabilities: { liveStatus: boolean };
  place?: { launched?: string | null } | null;
}[];

/** Not heard of since its tmux session began (matching either its own id or the launch id it was started with).
 *  Times alone do not tell: after the clock was set back every report lies before the start, so one that
 *  reported and still runs counts as heard too (the same rule as `Inner::heard_of` in bridge.rs). */
export const silent = (p: { id: string; since: number }, known: Known) =>
  !known.some((k) => (k.id === p.id || k.place?.launched === p.id) && (k.last >= p.since || (k.status !== "ended" && k.capabilities.liveStatus && k.alive === true)));
