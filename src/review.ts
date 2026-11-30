// "Review it" (docs/UMSETZUNG.md U12.1, decisions in docs/ARBEITSMODI.md 10): the user says what a
// reviewer should check, in their words; CodeDeck offers a template with what it knows (what the
// sessions were asked, what to look at) and a gap `[…]` the user must fill: what the work is for,
// which CodeDeck never knows for sure. The request and the changes go into a file in
// `.scratch/handovers/`; the reviewer's first prompt names it. Not as attachments: those wait for the
// session the user meant them for.

import { giveHandover, gitSnapshots, openSession, pairStart, sessionPrompts, startHandover, type Handover, type HandoverRequest, type RepoStatus, type Session, type Snapshot } from "./backend";
import { changeRef, changesText, EMPTY_TREE, short, type ChangeRef, type ChangeScope } from "./changes";
import { t } from "./i18n";
import { turnsOf, type Turn } from "./turns";

/** A turn's closing words, word for word, for the reviewer. */
export interface Report {
  /** The session and when its turn ended: the same report attached twice is one */
  id: string;
  /** For the assistant (English), e.g. `the session "Rate limiter"` */
  who: string;
  /** For the interface */
  shown: string;
  text: string;
}

const quote = (text: string) => text.split("\n").map((l) => (l ? `> ${l}` : ">"));

export function reportsText(list: Report[]): string {
  return list.map((r) => [`The closing words of ${r.who}, as it said them:`, "", ...quote(r.text)].join("\n")).join("\n\n");
}


/** A file or folder of the project to review as it is (a document, a concept, code). */
export interface ReviewPath {
  /** Project-relative */
  path: string;
  dir: boolean;
}

/** Where a review starts: the work of one session, the changes of one repository, or files as they are. */
export type ReviewSource = { kind: "session"; session: Session } | { kind: "repo"; repo: RepoStatus } | { kind: "files"; paths: ReviewPath[] };

/** What to review: a session's latest turn, everything not committed, everything not pushed, or files as they are. */
export type ReviewScope = "turn" | "uncommitted" | "unpushed" | "files";
/** Which prompts the template quotes: all since the last commit, only the last, none. */
export type ReviewTask = "all" | "last" | "none";

export const scopesOf = (source: ReviewSource): ReviewScope[] =>
  source.kind === "session" ? ["turn", "uncommitted"] : source.kind === "repo" ? ["uncommitted", "unpushed"] : ["files"];

/** What the reviewer may look at closely in code, and in a document or concept; each says in a few words what that means. */
export const FOCUS = ["purpose", "bugs", "architecture", "readability", "ux", "translation", "tests", "security", "performance"] as const;
export const FOCUS_DOC = ["purpose", "completeness", "contradictions", "clarity", "feasibility", "structure", "language"] as const;
export type Focus = (typeof FOCUS)[number] | (typeof FOCUS_DOC)[number];

/** Is it a document (a concept, a plan, notes) rather than code: by the files' endings. */
const DOCUMENT = /\.(md|markdown|txt|adoc|asciidoc|rst|org|tex)$/i;
export function looksLikeDocuments(paths: ReviewPath[]): boolean {
  return paths.every((p) => (p.dir ? /(^|\/)(docs?|design|konzept|concepts?)$/i.test(p.path) : DOCUMENT.test(p.path)));
}

/** A review's focus offered for the kind of thing it reviews. */
export type ReviewKind = "code" | "document";
export const focusOf = (kind: ReviewKind): readonly Focus[] => (kind === "document" ? FOCUS_DOC : FOCUS);
export const focusStart = (kind: ReviewKind): Focus[] => (kind === "document" ? ["purpose", "completeness", "contradictions"] : ["purpose", "bugs"]);

export const focusLabel = (f: Focus): string =>
  ({
    purpose: t("Fits its purpose"),
    bugs: t("Bugs & edge cases"),
    architecture: t("Architecture"),
    readability: t("Readability"),
    ux: t("UI/UX"),
    translation: t("Texts & translation"),
    tests: t("Tests"),
    security: t("Security"),
    performance: t("Performance"),
    completeness: t("Completeness"),
    contradictions: t("Contradictions"),
    clarity: t("Clarity"),
    feasibility: t("Feasibility"),
    structure: t("Structure"),
    language: t("Language"),
  })[f];

const focusMeans = (f: Focus): string =>
  ({
    purpose: t("does it do what it is for (see above): gaps, deviations, things nobody asked for"),
    bugs: t("logic errors, edge cases, error handling, existing behaviour that breaks"),
    architecture: t("clear responsibilities and dependencies, good encapsulation, no duplication, fits the existing design"),
    readability: t("names, comments, needless complexity, dead code"),
    ux: t(
      "is the interface intuitive, clear and comfortable: one sees what matters and what to do next, it behaves as one expects and like the rest of the app, it says what happens, works by keyboard and at any window size",
    ),
    translation: t("texts complete and translated, consistent terms, natural language"),
    tests: t("is what matters tested, and do the tests check the right thing"),
    security: t("input, paths, secrets and permissions"),
    performance: t("needless work, large amounts of data, an interface that blocks"),
    completeness: t("is everything there that is needed to decide and to build: cases, limits, open questions"),
    contradictions: t("does it contradict itself, the rest of the project's documents or the code"),
    clarity: t("can someone new follow it: terms explained, one thought per paragraph, examples where they help"),
    feasibility: t("can it be built as described, with the means at hand, and what would be hard"),
    structure: t("is it in an order that leads, are headings and parts where one looks for them"),
    language: t("plain, precise, consistent terms, no filler"),
  })[f];

/** The gap in the template the user must fill. */
export const GAP = "[…]";

/** What the session(s) were asked, word for word, for the template. */
export interface Asked {
  who: string;
  prompts: string[];
}

/** The request as offered, in the language of the interface. The user changes it at will and must fill the gap. */
export function reviewTemplate(scope: ReviewScope, source: ReviewSource, focus: Focus[], asked: Asked[]): string {
  const what =
    source.kind === "files"
      ? filesNamed(source.paths)
      : scope === "turn" && source.kind === "session"
      ? t("the latest turn of the session “{who}”", { who: source.session.title ?? source.session.short })
      : scope === "unpushed"
        ? t("all changes not pushed yet")
        : t("all uncommitted changes");
  const lines = [t("Review {what}.", { what }), "", `${t("What it is for:")} ${GAP}`];
  for (const a of asked.filter((x) => x.prompts.length)) {
    lines.push("", t("The session “{who}” was asked:", { who: a.who }), ...a.prompts.flatMap((p, i) => [...(i ? [">"] : []), ...quote(p)]));
  }
  // "Look closely at" read as "also": the review went over everything (practice test 2026-11-29)
  return withFocus(lines.join("\n"), focus, t("Review with regard to:"));
}

/** Files and folders, named for the request in the language of the interface. */
function filesNamed(paths: ReviewPath[]): string {
  if (paths.length === 1) return paths[0].dir ? t("the folder “{path}”", { path: paths[0].path || "." }) : t("the file “{path}”", { path: paths[0].path });
  return t("these files and folders: {list}", { list: paths.map((p) => (p.dir ? `${p.path}/` : p.path)).join(", ") });
}

/**
 * The request with its focus section as the chips say: the heading and its `- ` lines replaced in
 * place, so that the user's own changes elsewhere stay (practice test 2026-11-30: once the text was
 * edited the chips did nothing); appended when the user removed it; gone without chips.
 */
export function withFocus(text: string, focus: Focus[], heading: string): string {
  const block = focus.length ? [heading, ...focus.map((f) => `- ${focusLabel(f)}: ${focusMeans(f)}`)].join("\n") : "";
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return block ? `${text.trimEnd()}\n\n${block}` : text;
  let end = start + 1;
  while (end < lines.length && lines[end].trimStart().startsWith("- ")) end += 1;
  const before = lines.slice(0, start).join("\n").trimEnd();
  const after = lines.slice(end).join("\n").trim();
  return [before, block, after].filter(Boolean).join("\n\n");
}

/** Turns of one session that ended together (one per repository it wrote in): its latest turn. */
export function lastTurnOf(turns: Turn[], session: string): Turn[] {
  const ended = turns.filter((tn) => tn.session === session && tn.to);
  if (!ended.length) return [];
  const latest = Math.max(...ended.map((tn) => tn.at));
  // The repositories of one turn get their end within moments of each other
  return ended.filter((tn) => latest - tn.at <= 120);
}

const where = (repo: RepoStatus) => (repo.path ? ` in ${repo.name}` : "");
const whereShown = (repo: RepoStatus) => (repo.path ? ` ${t("in {repo}", { repo: repo.name })}` : "");

/** The change a turn made. */
export function turnScope(turn: Turn, repo: RepoStatus): ChangeScope {
  const what = turn.prompt ? ` (${turn.prompt})` : "";
  return { repo, range: ["diff", short(turn.from), short(turn.to!)], label: `Turn ${turn.n}${what}${where(repo)}`, shown: `${t("Turn {n}", { n: turn.n })}${what}${whereShown(repo)}`, worktree: false };
}

/** All uncommitted changes of a repository. */
export function uncommittedScope(repo: RepoStatus): ChangeScope {
  return { repo, range: ["diff", repo.head ? "HEAD" : EMPTY_TREE], label: `Uncommitted changes${where(repo)}`, shown: `${t("Uncommitted changes")}${whereShown(repo)}`, worktree: true };
}

/** All a repository has that its upstream has not: its commits since, and what is not committed. */
export function unpushedScope(repo: RepoStatus): ChangeScope {
  return {
    repo,
    range: ["diff", repo.upstream!],
    label: `Changes not pushed yet (against ${repo.upstream})${where(repo)}`,
    shown: `${t("Changes not pushed yet")}${whereShown(repo)}`,
    worktree: true,
  };
}

/** What CodeDeck knows about the work to review, gathered when the dialog opens. */
export interface Gathered {
  refs: ChangeRef[];
  /** Per session that worked on it: its prompts since its first turn not committed, oldest first */
  asked: Asked[];
  /** Per such session: its latest closing words */
  reports: Report[];
}

/** Sessions that made the turns in question, with when their first such turn began (ms). */
function sessionsOf(turns: Turn[], snapshots: Snapshot[]): Map<string, number> {
  const began = new Map<string, number>();
  for (const tn of turns) {
    if (!tn.session) continue;
    const at = (snapshots.find((s) => s.hash === tn.from)?.at ?? tn.at) * 1000;
    began.set(tn.session, Math.min(at, began.get(tn.session) ?? at));
  }
  return began;
}

export async function gather(project: string, source: ReviewSource, scope: ReviewScope, repos: RepoStatus[], sessions: Session[]): Promise<Gathered> {
  const snapshots = await gitSnapshots(repos.map((x) => x.path));
  const turns = turnsOf(repos, snapshots, sessions);
  let refs: ChangeRef[];
  let mine: Turn[];
  if (source.kind === "files") return { refs: [], asked: [], reports: [] };
  if (source.kind === "session") {
    mine = turns.filter((tn) => tn.session === source.session.id);
    const last = lastTurnOf(turns, source.session.id);
    refs =
      scope === "turn"
        ? last.flatMap((tn) => {
            const repo = repos.find((x) => x.path === tn.repo);
            return repo ? [changeRef(turnScope(tn, repo))] : [];
          })
        : repos.filter((x) => x.files.length > 0).map((x) => changeRef(uncommittedScope(x)));
  } else {
    mine = turns.filter((tn) => tn.repo === source.repo.path);
    refs = [changeRef(scope === "unpushed" && source.repo.upstream ? unpushedScope(source.repo) : uncommittedScope(source.repo))];
  }
  const involved = sessionsOf(mine, snapshots);
  const asked: Asked[] = [];
  const said: Report[] = [];
  for (const [id, since] of involved) {
    const s = sessions.find((x) => x.id === id);
    const who = s?.title ?? s?.short ?? id.slice(0, 8);
    const prompts = await sessionPrompts(project, id, Math.max(0, since - 60_000)).catch(() => [] as string[]);
    if (prompts.length) asked.push({ who, prompts });
    const text = lastTurnOf(turns, id).find((tn) => tn.report)?.report ?? s?.report;
    if (text) said.push({ id, who: `the session "${who}"`, shown: who, text });
  }
  return { refs, asked, reports: said };
}

/** The prompts the template quotes, as chosen. */
export const askedFor = (asked: Asked[], task: ReviewTask): Asked[] =>
  task === "none" ? [] : task === "last" ? asked.map((a) => ({ ...a, prompts: a.prompts.slice(-1) })) : asked;

/** Where a handover's file lies, as the backend names it (`.scratch/handovers/<file>.md`, a plain name). */
export function handoverPath(file: string): string {
  const stem = file.replace(/[^A-Za-z0-9-]/g, "-").toLowerCase().replace(/^-+|-+$/g, "");
  return `.scratch/handovers/${stem || "handover"}.md`;
}

/** What to paste into a running session for a handover: its first prompt with the file in it. */
export const pasteText = (prompt: string, file: string) => prompt.trim().replace("{file}", handoverPath(file));

/**
 * What a running session gets pasted: the request itself, so that one sees what one sends (user,
 * 2026-11-30: "if we must paste, why a file and not the text?"), under a line naming its file,
 * by which CodeDeck knows it was pasted and which keeps the record. `{file}` as in `pasteText`.
 */
export const wholePrompt = (text: string) => `${t("Handover {file}:")}\n\n${text.trim()}`;

/** The file the request goes into, e.g. `2026-11-29-1946-config-defaults`. */
export function reviewFile(who: string, at = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const slug = who.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}-${slug || "review"}`;
}

/** The file's text: the user's request first, then what to review (the changes, or files as they are) and the closing words (English, as all the reviewer gets from CodeDeck). */
export function requestText(request: string, refs: ChangeRef[], said: Report[], paths: ReviewPath[] = []): string {
  const parts = ["# Review request", "", request.trim()];
  if (refs.length) parts.push("", "## The changes", "", changesText(refs));
  if (paths.length)
    parts.push("", "## What to review", "", "These, as they are now in the project (a folder with everything in it):", "", ...paths.map((p) => `- \`${p.dir ? `${p.path || "."}/` : p.path}\``));
  if (said.length) parts.push("", "## What the sessions said at the end", "", reportsText(said));
  return parts.join("\n") + "\n";
}

/** The line of the request that says what the work is for, as the user filled it in (for the card). */
export function purposeOf(request: string): string | null {
  const head = t("What it is for:");
  const line = request.split("\n").find((l) => l.trim().startsWith(head));
  const said = line?.trim().slice(head.length).trim();
  return said && !said.includes(GAP) ? said : null;
}

/** Starts the reviewer in `account` with the request: a handover (docs/ARBEITSMODI.md 3). Its id. */
export async function startReview(project: string, account: string, source: ReviewSource, request: string, got: Gathered, scope: ReviewScope): Promise<string> {
  return startHandover(project, account, reviewRequest(source, request, got, scope));
}

/**
 * Starts a review pair (docs/ARBEITSMODI.md 4): the reviewer in `account` beside the coder, at once with
 * the first request. The pair's id.
 */
export async function startPairReview(project: string, account: string, coder: Session, request: string, got: Gathered, scope: ReviewScope): Promise<string> {
  const handover = reviewRequest({ kind: "session", session: coder }, request, got, scope);
  return pairStart(project, "review", { id: coder.id, role: "coder" }, { account, role: "reviewer", readOnly: true, title: handover.title ?? handover.subject }, null, handover);
}

/** Starts a review pair without a first request: the reviewer waits for one. The pair's id. */
export async function startPartner(project: string, account: string, coder: Session): Promise<string> {
  const title = t("Review: {who}", { who: coder.title ?? coder.short });
  return pairStart(project, "review", { id: coder.id, role: "coder" }, { account, role: "reviewer", readOnly: true, title }, null, null);
}

/** The handover for a new reviewer, as `startReview` and `startPairReview` give it. */
function reviewRequest(source: ReviewSource, request: string, got: Gathered, scope: ReviewScope): HandoverRequest {
  // What it is about, with how much of it: "prüft Maillet" said too little (practice test 2026-11-29)
  const subject =
    source.kind === "session"
      ? scope === "turn"
        ? (source.session.title ?? source.session.short)
        : t("uncommitted changes of {who}", { who: source.session.title ?? source.session.short })
      : source.kind === "repo"
        ? scope === "unpushed"
          ? t("changes not pushed yet in {repo}", { repo: source.repo.name })
          : t("uncommitted changes in {repo}", { repo: source.repo.name })
        : source.paths.length === 1
          ? source.paths[0].path || "."
          : t("{n} files and folders", { n: source.paths.length });
  const paths = source.kind === "files" ? source.paths : [];
  const text = requestText(request, got.refs, got.reports, paths);
  return {
    kind: "review",
    role: "reviewer",
    readOnly: true,
    subject,
    // The subject alone: the role chip says it is a review (user, 2026-11-29: "prüf…" three times)
    title: subject,
    purpose: purposeOf(request),
    from: source.kind === "session" ? source.session.id : null,
    // The request itself as its first prompt, not a pointer to its file (user, 2026-11-30)
    prompt: wholePrompt(text),
    text,
    file: reviewFile(subject),
  };
}

/* ── Asking for a review from anywhere ───────────────────────────────────── */

let asked: ReviewSource | null = null;
const askListeners = new Set<() => void>();

/** Opens the review dialog for `source` (the file list's menu, which has no sessions at hand). */
export function askReview(source: ReviewSource) {
  asked = source;
  askListeners.forEach((l) => l());
}

export function reviewAsked(): ReviewSource | null {
  return asked;
}

export function doneAsking() {
  asked = null;
  askListeners.forEach((l) => l());
}

export function onReviewAsked(listener: () => void): () => void {
  askListeners.add(listener);
  return () => void askListeners.delete(listener);
}

/* ── The review dialogue (docs/ARBEITSMODI.md 10.11) ─────────────────────── */

/** What the dialog keeps per project: who reviews, and what to look at, per kind. */
export interface ReviewPrefs {
  account?: string;
  focus?: Partial<Record<ReviewKind, Focus[]>>;
}

const prefsKey = (project: string) => `codedeck.review.prefs:${project}`;

export function reviewPrefs(project: string): ReviewPrefs {
  try {
    return JSON.parse(localStorage.getItem(prefsKey(project)) ?? "{}") as ReviewPrefs;
  } catch {
    return {};
  }
}

export function keepPrefs(project: string, account: string, kind: ReviewKind, focus: Focus[]) {
  const old = reviewPrefs(project);
  try {
    localStorage.setItem(prefsKey(project), JSON.stringify({ account, focus: { ...old.focus, [kind]: focus } }));
  } catch {
    // Without storage the dialog offers its defaults next time
  }
}

/** The session a handover went to, if it is listed (by its id, or the one CodeDeck gave it). */
export function takerOf(h: Handover, sessions: Session[]): Session | undefined {
  return h.to ? sessions.find((s) => s.id === h.to || s.place?.launched === h.to) : undefined;
}

/** The handovers a session took, newest first. */
export function handoversTo(session: Session, handovers: Handover[]): Handover[] {
  return handovers.filter((h) => h.to === session.id || (!!session.place?.launched && h.to === session.place.launched)).sort((a, b) => b.at - a.at);
}

/** The latest review of `coder`'s work whose reviewer is still listed. */
export function reviewerOf(coder: string, sessions: Session[], handovers: Handover[]): { session: Session; handover: Handover } | null {
  const reviews = handovers.filter((h) => h.from === coder && h.role === "reviewer" && h.stage !== "dropped").sort((a, b) => b.at - a.at);
  for (const handover of reviews) {
    const session = takerOf(handover, sessions);
    if (session) return { session, handover };
  }
  return null;
}

/** The request for a second look by the same reviewer, in the language of the interface. */
export function recheckTemplate(coder: Session, lastResult: string, focus: Focus[], stale = false): string {
  const who = coder.title ?? coder.short;
  const lines = [
    stale
      ? // Its findings never went back: the session worked on without them (practice test 2026-11-30)
        t("Review what the session “{who}” did since your last review ({file}): which of your findings are still open, and is the new work sound?", { who, file: lastResult })
      : t("Review the new turn of the session “{who}”: are the findings of your last review ({file}) dealt with, and did something else break on the way?", { who, file: lastResult }),
    "",
    `${t("Review this time with regard to:")} ${GAP}`,
  ];
  return withFocus(lines.join("\n"), focus, t("As before, with regard to:"));
}

/**
 * Hands a new request to a reviewer that runs already: the request goes into a file, what to paste
 * there onto the clipboard, and the reviewer's terminal opens (CodeDeck never types into a session).
 * The handover waits until the reviewer's prompt names the file.
 */
export async function recheck(project: string, reviewer: Session, coder: Session, request: string, got: Gathered, within: { pair: string; first: boolean } | null = null): Promise<void> {
  const subject = coder.title ?? coder.short;
  const first = within?.first ?? false;
  const file = reviewFile(first ? subject : `${subject}-recheck`);
  const text = requestText(request, got.refs, got.reports);
  const prompt = wholePrompt(text);
  // At once, while the click still counts: later the window may not write to the clipboard
  const copied = navigator.clipboard.writeText(pasteText(prompt, file));
  await giveHandover(project, reviewer.id, {
    kind: first ? "review" : "recheck",
    role: "reviewer",
    readOnly: true,
    subject,
    title: null,
    purpose: purposeOf(request),
    from: coder.id,
    prompt,
    text,
    file,
    pair: within?.pair ?? null,
  });
  await copied;
  // Where it can be reached: its desktop app first, else its terminal (as a double click on its card)
  await openSession(project, reviewer.id, "auto").catch(() => {});
}

/** Where the review dialogue of `coder` stands, for its card. */
export type DialogueState = { kind: "none" } | { kind: "reviewing"; reviewer: Session; handover: Handover } | { kind: "reviewed"; reviewer: Session; handover: Handover; since: boolean };

/**
 * `reviewing` until its reviewer answered; `reviewed` once it did, with `since` when the coder
 * finished a turn after that answer (the review no longer covers the latest work).
 */
export function dialogueOf(coder: Session, sessions: Session[], handovers: Handover[]): DialogueState {
  const found = reviewerOf(coder.id, sessions, handovers);
  if (!found) return { kind: "none" };
  const { session: reviewer, handover } = found;
  if (handover.stage === "given" || handover.stage === "pasting" || handover.stage === "working") return { kind: "reviewing", reviewer, handover };
  return { kind: "reviewed", reviewer, handover, since: (coder.turnDone ?? 0) > handover.changed };
}
