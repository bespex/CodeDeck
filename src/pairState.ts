// Where a session pair stands and what comes next (docs/ARBEITSMODI.md 4, U13.2). Worked out each
// time from the pair, its sessions and its handovers, never kept: the pair stores only who belongs to
// it, so the two cannot disagree. No imports: tested on its own (tools/pair-test.mjs).

/** As much of a session as is needed here (see `Session` in backend.ts). */
export interface PairSession {
  id: string;
  status: "working" | "waiting" | "idle" | "ended";
  turnDone: number | null;
  place?: { launched?: string | null } | null;
}

/** As much of a handover as is needed here (see `Handover` in backend.ts). */
export interface PairHandover {
  id: string;
  at: number;
  kind: string;
  stage: "given" | "pasting" | "working" | "answered" | "returned" | "dropped";
  pair: string | null;
  to: string | null;
  changed: number;
}

export interface PairData {
  id: string;
  mode: "review" | "planBuild" | "relay";
  members: { id: string; role: string | null }[];
}

/**
 * Where a review pair stands:
 * - `starting`: the reviewer was started and has not reported yet
 * - `coderWorking`: nothing to review yet, the coder is at it
 * - `ready`: the coder's turn is done and nobody reviewed it: review it
 * - `pasteReview` / `pasteReturn`: a request or instruction is on the clipboard and not pasted yet
 * - `reviewing`: the reviewer works on it
 * - `answered`: the findings are there, waiting for you
 * - `stale`: the findings are there, but the coder worked on since (you let it): review again, or look at them
 * - `fixing`: the coder works through the findings
 * - `fixed`: the coder's turn after the findings is done: look again
 * - `dropped`: the last review was let go
 */
export type PairStage = "starting" | "coderWorking" | "ready" | "pasteReview" | "reviewing" | "answered" | "stale" | "pasteReturn" | "fixing" | "fixed" | "dropped";

/** The one next step, as the pair's head offers it. */
export type PairNext = "review" | "recheck" | "result" | "copy" | "resume";

/** What is wrong with a pair, with a way to repair it where there is one. */
export type PairBroken = "partnerEnded" | "partnerMissing" | "coderEnded" | "coderMissing";

export interface PairState<S extends PairSession = PairSession> {
  /** The sessions as they are listed now, if they are */
  coder: S | null;
  partner: S | null;
  stage: PairStage;
  next: PairNext | null;
  /** A second way beside the next step, offered quietly (the findings when a review is due again) */
  also: PairNext | null;
  /** What waits to be pasted, and where */
  paste: { handover: PairHandover; to: "coder" | "partner" } | null;
  broken: PairBroken[];
  /** The handover the stage stems from, if any (the latest review, or the instruction back) */
  handover: PairHandover | null;
  /** The partner reviewed before: the next review is a second look */
  reviewedBefore: boolean;
  /** Whose move it is: one of the two sessions, or you */
  turn: "coder" | "partner" | "you" | null;
  /** The session shown whole; the other stands as a short line (user, 2026-11-30: who is at it is seen at once) */
  focus: "coder" | "partner";
  /** The step of the review cycle */
  step: PairStep;
  /** Reviews in this pair so far, let-go ones not counted */
  rounds: number;
  /** What went between the two last, which way, and whether it arrived */
  flow: { to: "coder" | "partner"; what: "request" | "findings"; arrived: boolean } | null;
}

/** The steps of a review cycle, as the pair's head shows them. */
export type PairStep = "build" | "review" | "findings" | "fix";

const STEP: Record<PairStage, PairStep> = {
  starting: "review",
  coderWorking: "build",
  ready: "build",
  pasteReview: "review",
  reviewing: "review",
  answered: "findings",
  stale: "review",
  pasteReturn: "fix",
  fixing: "fix",
  fixed: "fix",
  dropped: "build",
};

const TURN: Record<PairStage, "coder" | "partner" | "you"> = {
  starting: "partner",
  coderWorking: "coder",
  ready: "you",
  pasteReview: "you",
  reviewing: "partner",
  answered: "you",
  stale: "you",
  pasteReturn: "you",
  fixing: "coder",
  fixed: "you",
  dropped: "coder",
};

/** Shown whole: who is at it, else the one that delivered what waits for you (or where it is to be pasted). */
const FOCUS: Record<PairStage, "coder" | "partner"> = {
  starting: "partner",
  coderWorking: "coder",
  ready: "coder",
  pasteReview: "partner",
  reviewing: "partner",
  answered: "partner",
  stale: "coder",
  pasteReturn: "coder",
  fixing: "coder",
  fixed: "coder",
  dropped: "coder",
};

const REVIEWS = new Set(["review", "recheck"]);

/** A session by a member's id: its own, or the one CodeDeck started it under. */
export function memberSession<S extends PairSession>(id: string, sessions: S[]): S | null {
  return sessions.find((s) => s.id === id || s.place?.launched === id) ?? null;
}

/** The member who works (the coder), and the one who reviews. */
export function rolesOf(pair: PairData): { coder: string | null; partner: string | null } {
  const partner = pair.members.find((m) => m.role === "reviewer")?.id ?? pair.members[1]?.id ?? null;
  const coder = pair.members.find((m) => m.id !== partner)?.id ?? null;
  return { coder, partner };
}

const latest = <T extends { at: number }>(list: T[]): T | null => list.reduce<T | null>((a, b) => (!a || b.at >= a.at ? b : a), null);

/**
 * Where a review pair stands. `pending` are the ids of sessions CodeDeck started that have not
 * reported yet (their "Starting…" rows).
 */
export function pairState<S extends PairSession, H extends PairHandover>(pair: PairData, sessions: S[], handovers: H[], pending: string[] = []): PairState<S> & { handover: H | null; paste: { handover: H; to: "coder" | "partner" } | null } {
  const ids = rolesOf(pair);
  const coder = ids.coder ? memberSession(ids.coder, sessions) : null;
  const partner = ids.partner ? memberSession(ids.partner, sessions) : null;
  const starting = !partner && !!ids.partner && pending.includes(ids.partner);
  const broken: PairBroken[] = [];
  if (!coder) broken.push("coderMissing");
  else if (coder.status === "ended") broken.push("coderEnded");
  if (!partner && !starting) broken.push("partnerMissing");
  else if (partner?.status === "ended") broken.push("partnerEnded");

  const mine = handovers.filter((h) => h.pair === pair.id);
  const review = latest(mine.filter((h) => REVIEWS.has(h.kind)));
  const back = latest(mine.filter((h) => h.kind === "return" && (!review || h.at >= review.at)));
  const coderDone = !!coder && coder.status === "idle" && coder.turnDone !== null;
  const doneAfter = (at: number) => coderDone && (coder!.turnDone ?? 0) > at;

  let stage: PairStage;
  let next: PairNext | null = null;
  let also: PairNext | null = null;
  let paste: { handover: H; to: "coder" | "partner" } | null = null;
  let handover: H | null = review;
  // Not reported yet, also when it started with its first request: it may ask first (trust the folder?)
  if (starting && (!review || review.stage === "given")) {
    stage = "starting";
  } else if (!review) {
    stage = coderDone ? "ready" : "coderWorking";
    next = coderDone ? "review" : null;
  } else if (review.stage === "pasting") {
    stage = "pasteReview";
    next = "copy";
    paste = { handover: review, to: "partner" };
  } else if (review.stage === "given" || review.stage === "working") {
    stage = "reviewing";
  } else if (review.stage === "answered" && doneAfter(review.changed)) {
    // The user had the coder go on before handing the findings back (practice test 2026-11-30): a new look is due
    stage = "stale";
    next = "recheck";
    also = "result";
  } else if (review.stage === "answered") {
    stage = "answered";
    next = "result";
  } else if (review.stage === "dropped") {
    stage = "dropped";
    next = doneAfter(review.changed) ? "review" : null;
  } else if (back?.stage === "pasting") {
    stage = "pasteReturn";
    next = "copy";
    paste = { handover: back, to: "coder" };
    handover = back;
  } else if (doneAfter(Math.max(review.changed, back?.changed ?? 0))) {
    stage = "fixed";
    next = "recheck";
  } else {
    stage = "fixing";
    handover = back ?? review;
  }
  // A step that needs a partner who is gone: bring it back first
  const needsPartner = next === "review" || next === "recheck" || (next === "copy" && paste?.to === "partner");
  if (needsPartner && broken.includes("partnerEnded")) next = "resume";
  else if (needsPartner && broken.includes("partnerMissing")) next = null;
  const rounds = mine.filter((h) => REVIEWS.has(h.kind) && h.stage !== "dropped").length;
  const last = latest(mine.filter((h) => REVIEWS.has(h.kind) || h.kind === "return"));
  const flow = last && last.stage !== "dropped" ? { to: last.kind === "return" ? ("coder" as const) : ("partner" as const), what: last.kind === "return" ? ("findings" as const) : ("request" as const), arrived: last.stage !== "pasting" && last.stage !== "given" } : null;
  // Nobody can move while a session that would is gone
  const turn = (TURN[stage] === "partner" && !partner) || (TURN[stage] === "coder" && !coder) ? null : TURN[stage];
  return { coder, partner, stage, next, also, paste, broken, handover, reviewedBefore: !!review && review.stage !== "dropped", turn, focus: FOCUS[stage], step: STEP[stage], rounds, flow };
}
