// "Review it" (docs/UMSETZUNG.md U12.1, decisions in docs/ARBEITSMODI.md 10): the user says what a
// reviewer should check, in their words; CodeDeck offers a template with what it knows (what the
// sessions were asked, what to look at) and a gap `[…]` the user must fill: what the work is for,
// which CodeDeck never knows for sure. The request and the changes go into a file in
// `.scratch/reviews/`; the reviewer's first prompt names it. Not as attachments: those wait for the
// session the user meant them for.

import { gitSnapshots, openSession, saveReview, sessionPrompts, startReviewer, type RepoStatus, type Session, type Snapshot } from "./backend";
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
  if (focus.length) lines.push("", t("Look closely at:"), ...focus.map((f) => `- ${focusLabel(f)}: ${focusMeans(f)}`));
  return lines.join("\n");
}

/** Files and folders, named for the request in the language of the interface. */
function filesNamed(paths: ReviewPath[]): string {
  if (paths.length === 1) return paths[0].dir ? t("the folder “{path}”", { path: paths[0].path || "." }) : t("the file “{path}”", { path: paths[0].path });
  return t("these files and folders: {list}", { list: paths.map((p) => (p.dir ? `${p.path}/` : p.path)).join(", ") });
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

/** Whose work a reviewer reviews, by the id CodeDeck gave the reviewer; kept on this computer. */
export interface Reviewed {
  /** The session whose work it is; `null` for the changes of a repository */
  of: string | null;
  project: string;
  at: number;
  /** The name of its files in `.scratch/reviews/`: `<file>.md` the request, `<file>-result.md` the result */
  file?: string;
}

const REVIEWED_KEY = "codedeck.reviewed";

function reviewedAll(): Record<string, Reviewed> {
  try {
    return JSON.parse(localStorage.getItem(REVIEWED_KEY) ?? "{}") as Record<string, Reviewed>;
  } catch {
    return {};
  }
}

/** Whose work the reviewer `session` reviews, if CodeDeck started it. */
export function reviewedBy(session: Session): Reviewed | null {
  return reviewedAll()[session.place?.launched ?? session.id] ?? reviewedAll()[session.id] ?? null;
}

function remember(reviewer: string, reviewed: Reviewed) {
  // A month is plenty: older reviews are done with
  const fresh = Object.entries(reviewedAll()).filter(([, r]) => Date.now() - r.at < 30 * 86_400_000);
  try {
    localStorage.setItem(REVIEWED_KEY, JSON.stringify(Object.fromEntries([...fresh, [reviewer, reviewed]])));
  } catch {
    // Without storage the findings still come; only the way back to the session is not offered
  }
}

/** Starts the reviewer in `account` with the request, and remembers whose work it reviews. */
export async function startReview(project: string, account: string, source: ReviewSource, request: string, got: Gathered): Promise<string> {
  const who = source.kind === "session" ? (source.session.title ?? source.session.short) : source.kind === "repo" ? source.repo.name : (source.paths[0]?.path.split("/").pop() || "files");
  const file = reviewFile(who);
  const paths = source.kind === "files" ? source.paths : [];
  const id = await startReviewer(project, account, t("Review the work as the file {file} asks."), requestText(request, got.refs, got.reports, paths), file);
  remember(id, { of: source.kind === "session" ? source.session.id : null, project, at: Date.now(), file });
  return id;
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

/** The reviewer that last reviewed the work of `coder`, if it is still listed. */
export function reviewerOf(coder: string, sessions: Session[]): { session: Session; reviewed: Reviewed } | null {
  const all = Object.entries(reviewedAll())
    .filter(([, r]) => r.of === coder)
    .sort(([, a], [, b]) => b.at - a.at);
  for (const [id, reviewed] of all) {
    const session = sessions.find((s) => s.id === id || s.place?.launched === id);
    if (session) return { session, reviewed };
  }
  return null;
}

/** The request for a second look by the same reviewer, in the language of the interface. */
export function recheckTemplate(coder: Session, lastResult: string, focus: Focus[]): string {
  const who = coder.title ?? coder.short;
  const lines = [
    t("Review the new turn of the session “{who}”: are the findings of your last review ({file}) dealt with, and did something else break on the way?", { who, file: lastResult }),
    "",
    `${t("Look closely at this time:")} ${GAP}`,
  ];
  if (focus.length) lines.push("", t("As before, also:"), ...focus.map((f) => `- ${focusLabel(f)}: ${focusMeans(f)}`));
  return lines.join("\n");
}

/**
 * Hands a new request to a reviewer that runs already: the request goes into a new file, the short
 * prompt that names it onto the clipboard, and the reviewer's terminal opens (CodeDeck never types
 * into a session). The reviewer's record follows the new file, so that its result is kept beside it.
 */
export async function recheck(project: string, reviewer: Session, reviewed: Reviewed, request: string, got: Gathered, coderName: string): Promise<void> {
  const file = reviewFile(`${coderName}-recheck`);
  const path = await saveReview(project, file, requestText(request, got.refs, got.reports));
  await navigator.clipboard.writeText(t("Review the work as the file {file} asks.").replace("{file}", path));
  remember(reviewer.place?.launched ?? reviewer.id, { ...reviewed, at: Date.now(), file });
  await openSession(project, reviewer.id, "terminal");
}

/** Where the review dialogue of `coder` stands, for its card. */
export type DialogueState = { kind: "none" } | { kind: "reviewing"; reviewer: Session } | { kind: "reviewed"; reviewer: Session; since: boolean };

/**
 * `reviewing` while its reviewer works on it; `reviewed` once it answered, with `since` when the coder
 * finished a turn after that answer (the review no longer covers the latest work).
 */
export function dialogueOf(coder: Session, sessions: Session[]): DialogueState {
  const found = reviewerOf(coder.id, sessions);
  if (!found) return { kind: "none" };
  const { session: reviewer } = found;
  if (reviewer.status === "working" || reviewer.status === "waiting" || reviewer.turnDone == null) return { kind: "reviewing", reviewer };
  return { kind: "reviewed", reviewer, since: (coder.turnDone ?? 0) > (reviewer.turnDone ?? 0) };
}
