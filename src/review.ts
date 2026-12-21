// "Second opinion" (E7, docs/ENTSCHLACKEN.md 7; before: "Review it", docs/ARBEITSMODI.md 10): another
// AI looks at the work, only reading, as a report without a window or as a conversation in its
// terminal. The request is written from what CodeDeck knows (what the sessions were asked and said,
// the changes) and what the user wants looked at; it goes into a file in `.scratch/handovers/` and is
// the reviewer's first prompt.

import { giveHandover, gitSnapshots, handoverStage, openSession, sessionPrompts, startHandover, type Handover, type HandoverRequest, type HarnessInfo, type RepoStatus, type Session, type Snapshot } from "./backend";
import { awaitSessionStart, say, showSession, startsInDeck, useDeckSettings } from "./talk";
import { changeRef, changesText, EMPTY_TREE, short, type ChangeRef, type ChangeScope } from "./changes";
import { lang, t } from "./i18n";
import { inLanguage } from "./userLanguage";
import { turnsOf, type Turn } from "./turns";
import { shortId, sessionName } from "./assistant";
import { store } from "./store";

/** A turn's closing words, word for word, for the reviewer. */
interface Report {
  /** The session and when its turn ended: the same report attached twice is one */
  id: string;
  /** For the assistant (English), e.g. `the session "Rate limiter"` */
  who: string;
  /** For the interface */
  shown: string;
  text: string;
}

const quote = (text: string) => text.split("\n").map((l) => (l ? `> ${l}` : ">"));

function reportsText(list: Report[]): string {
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
export const scopesOf = (source: ReviewSource): ReviewScope[] =>
  source.kind === "session" ? ["turn", "uncommitted"] : source.kind === "repo" ? ["uncommitted", "unpushed"] : ["files"];

/** Is it a document (a concept, a plan, notes) rather than code: by the files' endings. */
const DOCUMENT = /\.(md|markdown|txt|adoc|asciidoc|rst|org|tex)$/i;
export function looksLikeDocuments(paths: ReviewPath[]): boolean {
  return paths.every((p) => (p.dir ? /(^|\/)(docs?|design|konzept|concepts?)$/i.test(p.path) : DOCUMENT.test(p.path)));
}

/** A review's focus offered for the kind of thing it reviews. */
export type ReviewKind = "code" | "document";
/** The gap in the template the user must fill. */
export const GAP = "[…]";

/** What the session(s) were asked, word for word, for the template. */
export interface Asked {
  who: string;
  prompts: string[];
}

/**
 * The request of a second opinion, in English like everything the reviewer gets from CodeDeck: what
 * to review, what the user wants looked at (optional), the sessions' prompts word for word, and what
 * to look at by default for code or a document.
 */
export function opinionText(scope: ReviewScope, source: ReviewSource, kind: ReviewKind, look: string, asked: Asked[]): string {
  const what =
    source.kind === "files"
      ? source.paths.length === 1
        ? `the ${source.paths[0].dir ? "folder" : "file"} \`${source.paths[0].path || "."}\``
        : `these files and folders: ${source.paths.map((p) => `\`${p.dir ? `${p.path}/` : p.path}\``).join(", ")}`
      : scope === "turn" && source.kind === "session"
        ? `the latest turn of the session "${sessionName(source.session)}"`
        : scope === "unpushed"
          ? "all changes not pushed yet"
          : "all uncommitted changes";
  const lines = [`Review ${what}.`];
  if (look.trim()) lines.push("", `Look especially at: ${look.trim()}`);
  for (const a of asked.filter((x) => x.prompts.length)) {
    lines.push("", `The session "${a.who}" was asked (what the work is for):`, ...a.prompts.flatMap((p, i) => [...(i ? [">"] : []), ...quote(p)]));
  }
  const by = kind === "document" ? "Is it complete, free of contradictions with itself, the other documents and the code, and clear to someone new?" : "Does it do what it is for, and are there bugs, unhandled edge cases or behaviour that breaks?";
  lines.push("", `Besides: ${by}`);
  return inLanguage(lang, lines.join("\n"));
}

/** The request for a second look by the same reviewer. */
export function recheckText(coder: Session, lastResult: string, look: string): string {
  const who = sessionName(coder);
  const lines = [`Review what the session "${who}" did since your last review (${lastResult}): which of your findings are still open, and is the new work sound?`];
  if (look.trim()) lines.push("", `Look especially at: ${look.trim()}`);
  return inLanguage(lang, lines.join("\n"));
}

/** Turns of one session that ended together (one per repository it wrote in): its latest turn. */
function lastTurnOf(turns: Turn[], session: string): Turn[] {
  const ended = turns.filter((tn) => tn.session === session && tn.to);
  if (!ended.length) return [];
  const latest = Math.max(...ended.map((tn) => tn.at));
  // The repositories of one turn get their end within moments of each other
  return ended.filter((tn) => latest - tn.at <= 120);
}

const where = (repo: RepoStatus) => (repo.path ? ` in ${repo.name}` : "");
const whereShown = (repo: RepoStatus) => (repo.path ? ` ${t("in {repo}", { repo: repo.name })}` : "");

/** The change a turn made. */
function turnScope(turn: Turn, repo: RepoStatus): ChangeScope {
  const what = turn.prompt ? ` (${turn.prompt})` : "";
  return { repo, range: ["diff", short(turn.from), short(turn.to!)], label: `Turn ${turn.n}${what}${where(repo)}`, shown: `${t("Turn {n}", { n: turn.n })}${what}${whereShown(repo)}`, worktree: false };
}

/** All uncommitted changes of a repository. */
function uncommittedScope(repo: RepoStatus): ChangeScope {
  return { repo, range: ["diff", repo.head ? "HEAD" : EMPTY_TREE], label: `Uncommitted changes${where(repo)}`, shown: `${t("Uncommitted changes")}${whereShown(repo)}`, worktree: true };
}

/** All a repository has that its upstream has not: its commits since, and what is not committed. */
function unpushedScope(repo: RepoStatus): ChangeScope {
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
    const who = s?.title ?? s?.short ?? shortId(id);
    const prompts = await sessionPrompts(project, id, Math.max(0, since - 60_000)).catch(() => [] as string[]);
    if (prompts.length) asked.push({ who, prompts });
    const text = lastTurnOf(turns, id).find((tn) => tn.report)?.report ?? s?.report;
    if (text) said.push({ id, who: `the session "${who}"`, shown: who, text });
  }
  return { refs, asked, reports: said };
}

/** Where a handover's file lies, as the backend names it (`.scratch/handovers/<file>.md`, a plain name). */
function handoverPath(file: string): string {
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
function requestText(request: string, refs: ChangeRef[], said: Report[], paths: ReviewPath[] = [], report = false): string {
  const parts = ["# Review request", "", request.trim()];
  // Nobody is at a report to answer a question: it would end there without findings
  if (report) parts.push("", "You run as a report, without anyone at the terminal: ask nothing, give your whole answer at once.");
  if (refs.length) parts.push("", "## The changes", "", changesText(refs));
  if (paths.length)
    parts.push("", "## What to review", "", "These, as they are now in the project (a folder with everything in it):", "", ...paths.map((p) => `- \`${p.dir ? `${p.path || "."}/` : p.path}\``));
  if (said.length) parts.push("", "## What the sessions said at the end", "", reportsText(said));
  return parts.join("\n") + "\n";
}

/** Starts the reviewer in `account` with the request: a handover (docs/ARBEITSMODI.md 3). Its id. */
export async function startReview(project: string, account: string, source: ReviewSource, request: string, got: Gathered, scope: ReviewScope, look = "", report = false, deck = false, model?: string | null): Promise<string> {
  return startHandover(project, account, { ...reviewRequest(source, request, got, scope, look, report), deck: deck && !report, ...(model !== undefined ? { model } : {}) });
}

/** The handover for a new reviewer, as `startReview` gives it. */
function reviewRequest(source: ReviewSource, request: string, got: Gathered, scope: ReviewScope, look: string, report: boolean): HandoverRequest {
  // What it is about, with how much of it: "prüft Maillet" said too little (practice test 2026-11-29)
  const subject =
    source.kind === "session"
      ? scope === "turn"
        ? sessionName(source.session)
        : t("uncommitted changes of {who}", { who: sessionName(source.session) })
      : source.kind === "repo"
        ? scope === "unpushed"
          ? t("changes not pushed yet in {repo}", { repo: source.repo.name })
          : t("uncommitted changes in {repo}", { repo: source.repo.name })
        : source.paths.length === 1
          ? source.paths[0].path || "."
          : t("{n} files and folders", { n: source.paths.length });
  const paths = source.kind === "files" ? source.paths : [];
  const text = requestText(request, got.refs, got.reports, paths, report);
  return {
    kind: "review",
    report,
    role: "reviewer",
    readOnly: true,
    subject,
    // The subject alone: the role chip says it is a review (user, 2026-11-29: "prüf…" three times)
    title: subject,
    // What the user wanted looked at: the card says what it is for
    purpose: look.trim() || null,
    from: source.kind === "session" ? source.session.id : null,
    // The request itself as its first prompt, not a pointer to its file (user, 2026-11-30)
    prompt: wholePrompt(text),
    text,
    file: reviewFile(subject),
  };
}

/* ── Asking for a review from anywhere ───────────────────────────────────── */

const asked = store<ReviewSource | null>(null);

/** Opens the review dialog for `source` (the file list's menu, which has no sessions at hand). */
export const askReview = (source: ReviewSource) => asked.set(source);

export const reviewAsked = asked.get;

export const doneAsking = () => asked.set(null);

export const onReviewAsked = asked.subscribe;

/* ── The review dialogue (docs/ARBEITSMODI.md 10.11) ─────────────────────── */

/** What the dialog keeps per project: who gives the second opinion, how, and which model per account. */
export interface ReviewPrefs {
  account?: string;
  mode?: "report" | "deck" | "conversation";
  models?: Record<string, string>;
}

const prefsKey = (project: string) => `codedeck.review.prefs:${project}`;

export function reviewPrefs(project: string): ReviewPrefs {
  try {
    return JSON.parse(localStorage.getItem(prefsKey(project)) ?? "{}") as ReviewPrefs;
  } catch {
    return {};
  }
}

export function keepPrefs(project: string, prefs: ReviewPrefs) {
  try {
    localStorage.setItem(prefsKey(project), JSON.stringify(prefs));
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

/** Whether a session runs in the deck: what it is given goes straight into its conversation. */
export const inDeck = (s: Session) => s.doors[0] === "deck";

/**
 * Gives a handover to a session that runs already (a way back: findings to the session whose work it
 * was, a recheck to the same reviewer, work given back after a relief). A session in the deck gets it
 * straight as a prompt (queued while it works) and its conversation shows; any other gets it through
 * the clipboard and opens where it can be reached (CodeDeck never types into a terminal). Call it in the
 * click: after the first wait the window may not write to the clipboard any more (practice test
 * 2026-11-29: NotAllowedError). The handover waits until the prompt naming its file arrives.
 */
export async function giveTo(project: string, s: Session, request: HandoverRequest): Promise<"said" | "copied"> {
  const deck = inDeck(s);
  const copied = deck ? Promise.resolve() : navigator.clipboard.writeText(pasteText(request.prompt, request.file));
  const prompt = await giveHandover(project, s.id, request);
  if (deck) {
    await say(s.id, { kind: "prompt", text: prompt });
    // Sent, not waiting to be pasted: whether or not its tool tells the prompt to the hooks as well
    await handoverStage(project, request.file, "working").catch(() => {});
    showSession(s.id, true);
    return "said";
  }
  await copied;
  // Where it can be reached: its desktop app first, else its terminal (as a double click on its card)
  await openSession(project, s.id, "auto").catch(() => {});
  return "copied";
}

/**
 * Where a new session for a handover runs: in the deck when its tool can be led from there (and that
 * is not switched off), else in its terminal. The place chosen last for new sessions is offered.
 */
export function useNewPlace(harness: HarnessInfo | undefined): { can: boolean; offered: boolean } {
  const settings = useDeckSettings();
  const can = !!harness?.capabilities.converse && !settings.off.includes(harness.id);
  return { can, offered: !!harness && startsInDeck(harness.id, can) };
}

/** After a new session was started in the deck: its conversation opens once it is there. */
export const showWhenStarted = (sessions: Session[]) => awaitSessionStart("deck", sessions.map((s) => s.id));

/**
 * Hands a new request to a reviewer that runs already (see `giveTo`). The handover waits until the
 * reviewer's prompt names the file.
 */
export async function recheck(project: string, reviewer: Session, coder: Session, request: string, got: Gathered): Promise<"said" | "copied"> {
  const subject = sessionName(coder);
  const file = reviewFile(`${subject}-recheck`);
  // The request is in English, as all the reviewer gets
  const text = requestText(request, got.refs, got.reports);
  return giveTo(project, reviewer, {
    kind: "recheck",
    role: "reviewer",
    readOnly: true,
    subject,
    title: null,
    purpose: null,
    from: coder.id,
    prompt: wholePrompt(text),
    text,
    file,
  });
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
