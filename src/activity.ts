// Activity (roadmap U11): what the sessions did in the last day or days, worked out from the
// journal (`journal.rs`, one line per event, kept a week). Nothing is guessed: a request runs from
// your prompt to the end of its turn as the tool reported them. Pure (type-only imports), so
// tools/activity-test.mjs runs it in Node without a build.

import type { JournalLine } from "./backend";

export type Range = "2h" | "6h" | "24h" | "48h" | "3d" | "7d";
export const RANGES: Range[] = ["2h", "6h", "24h", "48h", "3d", "7d"];
const HOUR = 3600_000;
export const RANGE_MS: Record<Range, number> = { "2h": 2 * HOUR, "6h": 6 * HOUR, "24h": 24 * HOUR, "48h": 48 * HOUR, "3d": 3 * 24 * HOUR, "7d": 7 * 24 * HOUR };

/** One request: a prompt of yours and what came of it. */
export interface Ask {
  session: string;
  /** When you sent it (Unix ms) */
  at: number;
  /** When its turn ended; `null` while it runs */
  end: number | null;
  /** The prompt, shortened as the journal keeps it */
  text: string;
  /** The first words of what the assistant said at the end, when the tool said it */
  report?: string;
  /** Files it wrote, in the order first written */
  files: string[];
  /** How long it waited for you (an answer, a permission), in ms */
  waited: number;
  /** The steps it asked permission for, e.g. `Bash cargo test --all` */
  asked: string[];
}

interface Open extends Ask {
  waitFrom: number | null;
  last: number;
}

/**
 * The requests of all sessions since `from`, newest first. A prompt the tool made itself (the end
 * of a background job) is no request of yours: its work counts to the request before it.
 * `live` names the sessions working or waiting now: their open request runs; any other open one
 * ended at its last event (the end of the turn was not heard).
 */
export function asksOf(lines: JournalLine[], from: number, live: ReadonlySet<string>): Ask[] {
  const open = new Map<string, Open>();
  const done: Ask[] = [];
  const settleWait = (a: Open, at: number) => {
    if (a.waitFrom !== null) a.waited += Math.max(at - a.waitFrom, 0);
    a.waitFrom = null;
  };
  const close = (a: Open, at: number | null) => {
    if (at !== null) settleWait(a, at);
    const { waitFrom: _w, last: _l, ...ask } = a;
    done.push({ ...ask, end: at });
  };
  for (const line of [...lines].sort((a, b) => a.at - b.at)) {
    const id = line.session;
    if (!id) continue;
    let a = open.get(id);
    if (line.kind === "prompt_submitted" && line.taskEnded === undefined) {
      if (a) close(a, a.end ?? a.last);
      a = { session: id, at: line.at, end: null, text: line.text ?? "", files: [], waited: 0, asked: [], waitFrom: null, last: line.at };
      open.set(id, a);
      continue;
    }
    if (!a) continue;
    a.last = line.at;
    switch (line.kind) {
      case "prompt_submitted":
        // The tool's own prompt: the work goes on, the request is not over
        a.end = null;
        break;
      case "waiting":
        settleWait(a, line.at);
        a.waitFrom = line.at;
        if (line.about && !a.asked.includes(line.about)) a.asked.push(line.about);
        break;
      case "before_write":
      case "after_write":
        settleWait(a, line.at);
        if (line.kind === "after_write" && line.file && !a.files.includes(line.file)) a.files.push(line.file);
        break;
      case "turn_done":
        settleWait(a, line.at);
        a.end = line.at;
        if (line.text) a.report = line.text;
        break;
      case "session_ended":
        settleWait(a, line.at);
        close(a, a.end ?? line.at);
        open.delete(id);
        break;
    }
  }
  for (const a of open.values()) close(a, a.end ?? (live.has(a.session) ? null : a.last));
  return done.filter((a) => a.at >= from).sort((x, y) => y.at - x.at);
}

export interface WorkStats {
  asks: number;
  sessions: number;
  /** Time the AI worked (its turns, less waiting for you), in ms */
  worked: number;
  /** Middle length of an ended request, in ms */
  typical: number | null;
  /** Sessions working at the same time: on average while any worked, and at most */
  parallel: { mean: number; most: number };
  /** Waiting for you, in ms, and how much of it for a permission */
  waited: number;
  waitedForPermission: number;
  /** Requests begun per slot of `slot` ms from `from`, for a bar chart */
  rhythm: number[];
  slot: number;
  /** What it asked permission for most, e.g. `cargo test`, with how often */
  permissions: [string, number][];
}

/** The figures for "How you worked with the AI". */
export function statsOf(asks: Ask[], from: number, now: number, slots = 48): WorkStats {
  const spans = asks.map((a) => ({ from: Math.max(a.at, from), to: a.end ?? now, waited: a.waited }));
  const worked = spans.reduce((n, s) => n + Math.max(s.to - s.from - s.waited, 0), 0);
  const ended = asks
    .filter((a) => a.end !== null)
    .map((a) => a.end! - a.at)
    .sort((a, b) => a - b);
  const typical = ended.length ? ended[Math.floor(ended.length / 2)] : null;

  // Sweep over the starts and ends: how many ran at once, weighted by how long
  const edges = spans.flatMap((s) => [
    [s.from, 1],
    [s.to, -1],
  ]) as [number, number][];
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let running = 0;
  let most = 0;
  let busy = 0;
  let weighted = 0;
  let prev = edges[0]?.[0] ?? 0;
  for (const [at, step] of edges) {
    if (running > 0) {
      busy += at - prev;
      weighted += (at - prev) * running;
    }
    running += step;
    most = Math.max(most, running);
    prev = at;
  }

  const slot = Math.max((now - from) / slots, 1);
  const rhythm = Array.from({ length: slots }, () => 0);
  for (const a of asks) {
    const i = Math.floor((a.at - from) / slot);
    if (i >= 0 && i < slots) rhythm[i]++;
  }

  const count = new Map<string, number>();
  for (const a of asks) for (const step of a.asked) count.set(commandOf(step), (count.get(commandOf(step)) ?? 0) + 1);
  const permissions = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);

  return {
    asks: asks.length,
    sessions: new Set(asks.map((a) => a.session)).size,
    worked,
    typical,
    parallel: { mean: busy > 0 ? weighted / busy : 0, most },
    waited: asks.reduce((n, a) => n + a.waited, 0),
    waitedForPermission: asks.filter((a) => a.asked.length > 0).reduce((n, a) => n + a.waited, 0),
    rhythm,
    slot,
    permissions,
  };
}

/**
 * What a permission was for, short enough to count alike: a shell step by its command and first
 * word after it (`Bash cargo test --all` → `cargo test`), a file step by its tool (`Write`).
 */
export function commandOf(step: string): string {
  const [tool, ...rest] = step.split(" ");
  if (rest.length === 0) return tool;
  if (/[/.]/.test(rest[0]) && rest.length === 1) return tool;
  return rest.slice(0, 2).join(" ");
}

const DOCS = /\.(md|markdown|html?|txt|adoc|rst)$/i;
/** Documents among a request's files: what to read first. */
export const docsOf = (a: Ask) => a.files.filter((f) => DOCS.test(f));

/** The request of a session that something made at `time` came from: its latest prompt before then. */
export function askOf(asks: Ask[], session: string | null, time: number): Ask | undefined {
  // `asks` is newest first; a minute's grace for clocks of file systems and hooks
  return session ? asks.find((a) => a.session === session && a.at <= time + 60_000) : undefined;
}
