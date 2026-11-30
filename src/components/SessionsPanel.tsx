import { AccountMark } from "./ProjectMark";
import { accountLook, useAccounts } from "../accounts";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  ArrowUpRight,
  AtSign,
  Map as MapIcon,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Copy,
  Ellipsis,
  Monitor,
  GitCompareArrows,
  MessageSquare,
  Paperclip,
  Pencil,
  Play,
  Layers,
  Link2,
  Eraser,
  Loader,
  Radio,
  RotateCcw,
  Power,
  SquareTerminal,
  X,
  User,
  type LucideIcon,
} from "lucide-react";
import { DRAG_TYPE } from "./FilesPanel";
import { HookPanel } from "./AssistantStatus";
import { Tooltip, ToolTipBody } from "./Tooltip";
import { changes } from "../changes";
import { notes } from "../notes";
import { markers } from "../markers";
import { isTerminalDoor, pendingSession, forgetSession, tidySessions, openSession, openUrl, resumeSession, stopSession, renameSession, type AssistantState, type AccountUsage, type Entry, type Handover, type HarnessInfo, type Pair, type ProjectInfo, type RepoStatus, type Session } from "../backend";
import { ReviewButton } from "./ReviewPicker";
import { PairBlock } from "./PairBlock";
import { RoleChip, roleWorking } from "./RoleChip";
import { PartnerDialog } from "./PartnerDialog";
import { DialogueBadge, HandoverLine, ReviewOutcome } from "./ReviewOutcome";
import { AcceptButton, RelayButton, SpecButton } from "./PlanOutcome";
import { handoversTo } from "../review";
import { useProjectAccount, useProjectLook } from "../projectLook";
import { usePending, type Pending } from "../pending";
import { StartCommand, useSessionCommands } from "./SessionCommands";
import { HoverTools, Tool, ToolGap } from "./RowTools";
import { useContextMenu } from "./ContextMenu";
import { projectHarness, shortId, useConnections, useSessionMarks, type SessionMark } from "../assistant";
import { GoBadge, SessionBadge, otherLine } from "./SessionBadge";
import { HeaderBar } from "./HeaderBar";
import { SidebarSummary } from "./SidebarSummary";
import type { GitView } from "../git";
import type { OpenProject } from "./ProjectHeader";
import { needsYou, OPENED_AT, putAside, useNow, useWaiting, waitKey, waitsSince } from "../attention";
import { files, filesText, type Pin } from "../files";
import { formatTokens, useAttachedKinds } from "./AttachmentList";
import { openView } from "../view";
import { showTurnOf } from "../turns";
import { AttachTarget, ChooseTarget, TargetLost } from "./AttachTarget";
import { plural } from "../git";
import { LOCALE } from "./Trail";
import { blockedUntil, resetAt } from "../usage";
import { known, T, t } from "../i18n";
import { PreparedPrompts } from "./PreparedPrompts";
import { usePerProject } from "../projectMemory";

interface Props {
  assistant: AssistantState;
  pins: Pin[];
  onPin: (entry: Entry) => void;
  onUnpin: (id: string) => void;
  onClear: () => void;
  /** Shows a file the assistant wrote: selects it in the file list and the deck */
  onShowFile: (path: string) => void;
  project: ProjectInfo | null;
  onOpenProject: OpenProject;
  onToggleLog: () => void;
  git: GitView;
}

/**
 * The right column, in two areas: the sessions working in the project (those that wait for you
 * first, as their own group, coloured only while something does) and what goes out with your
 * next prompt. Below the header a
 * short summary of what file list, trail and views show; it also feeds the project's row in the
 * overview of all projects (docs/UEBERSICHT.md).
 */
export function SessionsPanel(props: Props) {
  // The prepared prompt open in its editor, kept per project; while one is, the Next prompt area takes more room
  const [openPrompt, setOpenPrompt] = usePerProject<string | null>("openPrompt", () => null);
  // Closed, the Next prompt area is as high as what it holds and the session list above gives way:
  // capped at 40% as a whole, it cut its own text short, since the prepared prompts below it never
  // shrink (user, 2026-11-23). What is attached has its own cap and scrolls
  const rows = openPrompt ? "grid-rows-[auto_auto_minmax(0,1fr)_minmax(0,1.5fr)]" : "grid-rows-[auto_auto_minmax(0,1fr)_auto]";
  return (
    <aside data-tour="sessions" className={`zone-side grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] ${rows} border-r border-line bg-panel`}>
      <HeaderBar project={props.project} />
      <SidebarSummary git={props.git} assistant={props.assistant} project={props.project} />
      <Sessions state={props.assistant} repos={props.git.repos} onShowFile={props.onShowFile} />
      <NextPrompt {...props} openPrompt={openPrompt} onOpenPrompt={setOpenPrompt} />
    </aside>
  );
}

const time = (ms: number) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

/**
 * What a session that answered a handover offers, by what it answered (docs/ARBEITSMODI.md 3): a
 * planner's specification, or the findings of a review, a plan check or an acceptance; and for a
 * builder that built something, "Let it be accepted".
 */
function Outcome({ session: s, review, project, onError }: { session: Session; review: { sessions: Session[]; handovers: Handover[]; repos: RepoStatus[]; harnesses: HarnessInfo[]; usage: AccountUsage[] }; project: string; onError: (e: unknown) => void }) {
  const answered = handoversTo(s, review.handovers).find((h) => h.stage !== "given" && h.stage !== "pasting");
  const common = { sessions: review.sessions, handovers: review.handovers, harnesses: review.harnesses, project, onError };
  return (
    <>
      {answered && s.role === "planner" && (answered.kind === "plan" || answered.kind === "return") ? (
        <SpecButton session={s} handover={answered} {...common} />
      ) : (answered && answered.kind !== "build" && answered.kind !== "return") || s.role === "reviewer" ? (
        <ReviewOutcome session={s} sessions={review.sessions} handovers={review.handovers} project={project} onError={onError} />
      ) : null}
      <AcceptButton session={s} repos={review.repos} {...common} />
    </>
  );
}

const titleOf = (s: Session) => s.title ?? t("Session {id}", { id: shortId(s.id) });
const markOf = (s: Session, known: SessionMark | null): SessionMark =>
  known ?? { color: `var(--color-session-${s.color})`, short: s.short, title: s.title };

/** The heading of an area: small capitals, as quiet as the area itself. */
function AreaHeader({ title, count, hint, asks, children }: { title: string; count?: number; hint?: string; asks?: boolean; children?: ReactNode }) {
  // The count is amber only while a session asks; finished turns alone are no call for attention
  const badge = `rounded-full px-1.5 text-[11px] font-semibold ${asks ? "bg-changed text-[var(--sx-on-warn,var(--color-base))]" : "bg-raised text-slate-200"}`;
  return (
    <header className="flex h-9 shrink-0 items-center gap-2 px-3">
      <h2 className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{title}</h2>
      {!!count &&
        (hint ? (
          <Tooltip content={<span>{hint}</span>}>
            <span className={badge}>{count}</span>
          </Tooltip>
        ) : (
          <span className={badge}>{count}</span>
        ))}
      {children && <div className="ml-auto flex min-w-0 items-center gap-1">{children}</div>}
    </header>
  );
}

/* ── Needs you ─────────────────────────────────────────────────────────────── */

/** A session that reports but has been idle this long is no longer one you are busy with. To become a setting. */
const EARLIER_AFTER_MS = 6 * 3600_000;

/* ── Sessions ──────────────────────────────────────────────────────────────── */

const STATUS_COLOR: Record<Session["status"], string> = {
  working: "bg-ai",
  waiting: "bg-changed",
  idle: "bg-slate-500",
  ended: "bg-slate-700",
};

/**
 * The point before the state. While the session works a ring spreads from it, plain to see
 * from the corner of the eye. Set a touch lower than the middle of the line: small letters sit
 * below it, and the point should sit with them.
 *
 * The ring also runs where the system asks for reduced motion: GTK reports that on some
 * desktops without the user having chosen it, the ring is small, and a working session must
 * never look the same as an idle one.
 */
function StatusDot({ status }: { status: Session["status"] }) {
  return (
    <span className="relative flex size-2 shrink-0 translate-y-px">
      {status === "working" && <span className="absolute inset-0 animate-ping rounded-full bg-ai opacity-80" />}
      <span className={`relative size-2 rounded-full ${STATUS_COLOR[status]}`} />
    </span>
  );
}

/**
 * The state in a word or two, with the time that matters: how long it has been asking, when its
 * turn ended (today the time, else the day), when it was last active. While it works there is none.
 * A finished turn you saw is quiet: it no longer waits for you.
 */
function statusWords(s: Session, now: number): { words: string; when: string | null; at: number | null; tone: Tone } {
  // The pill holds the word only, so the title keeps its room; the time stands quietly in the foot
  if (s.status === "working") return { words: t("working"), when: null, at: null, tone: "ai" };
  if (s.status === "waiting") {
    const minutes = Math.floor((now - s.last) / 60_000);
    return { words: t("asks"), when: minutes < 1 ? t("just now") : t("for {n} min", { n: minutes }), at: s.last, tone: "wait" };
  }
  if (s.status === "ended") return { words: t("ended"), when: since(s.last, now), at: s.last, tone: "quiet" };
  // Nothing was heard from it: whether it works right now is not known
  if (!s.capabilities.liveStatus) return { words: t("from its log"), when: since(s.last, now), at: s.last, tone: "quiet" };
  if (s.turnDone != null) return { words: t("finished"), when: since(s.turnDone, now), at: s.turnDone, tone: s.seen ? "quiet" : "done" };
  return { words: t("idle"), when: since(s.last, now), at: s.last, tone: "quiet" };
}

const DAY = 24 * 3600_000;

/** When, as short as it reads: minutes ago within the hour, today the time, then yesterday or the day. */
export function since(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{n} min ago", { n: minutes });
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return time(at);
  if (at >= midnight - DAY) return t("yesterday {time}", { time: time(at) });
  return new Date(at).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

/**
 * What a permission asks about, if the session said it with its last step: the command or the
 * file. Only when the question names that step's tool; another question (e.g. a choice) has
 * nothing to do with the step before it.
 */
function askedAbout(s: Session): string | null {
  const tool = s.step?.split(" ")[0];
  return s.status === "waiting" && tool && s.step !== tool && s.message?.includes(tool) ? s.step : null;
}

/** It can be continued from here: its process is gone, or never was known to run. */

/** How a state's pill is coloured: the status is what one looks for first (user, 2026-11-17). */
type Tone = "ai" | "wait" | "done" | "quiet" | "problem";
const PILL: Record<Tone, string> = {
  ai: "bg-ai/15 text-ai",
  wait: "bg-changed/20 text-changed",
  done: "bg-added/15 text-added",
  quiet: "bg-slate-500/15 text-slate-400",
  problem: "bg-problem/20 text-problem",
};

/**
 * The one thing that counts right now: the step while working, the question while waiting, then
 * the result. `from` says what it is made of, so that the fold-out does not say it again.
 */
function headline(s: Session): { text: string; from: "step" | "prompt" | "message" | "result" } {
  const prompt = { text: s.prompt ?? "", from: "prompt" as const };
  if (s.status === "working") return s.step ? { text: s.step, from: "step" } : s.prompt ? prompt : { text: t("Working"), from: "result" };
  if (s.status === "waiting") return { text: s.message ?? t("Waits for your answer"), from: "message" };
  if (s.touched.length > 0) return { text: t("Wrote {files}", { files: plural(s.touched.length, "file") }), from: "result" };
  return s.prompt ? prompt : { text: t("Nothing written"), from: "result" };
}

function Sessions({ state, repos, onShowFile }: { state: AssistantState; repos: RepoStatus[]; onShowFile: (path: string) => void }) {
  const look = useProjectLook(undefined);
  const mine = useProjectAccount(state, look);
  const hooks = useConnections();
  const harness = projectHarness(state);
  const marks = useSessionMarks();
  const now = useNow();
  // Not the ones you are busy with: ended, never reported (known from the log only), or idle for hours
  const isEarlier = (s: Session) =>
    s.status === "ended" || !s.capabilities.liveStatus || (s.status === "idle" && now - s.last > EARLIER_AFTER_MS);
  // One list in the order the sessions started: with one to three of them a card that changes its
  // place each time it asks or finishes costs more than it shows (user, 2026-11-20; replaces the
  // group "Needs you" of D27). What waits for you says so on its own card
  // Open pairs stand as one block each (docs/ARBEITSMODI.md 4): their sessions leave the lists below
  const pairs = state.pairs.filter((p) => p.closed === null);
  const pairOf = (s: Session) => pairs.find((p) => p.members.some((m) => m.id === s.id || (!!s.place?.launched && m.id === s.place.launched)));
  const current = state.sessions.filter((s) => !isEarlier(s) && !pairOf(s));
  const earlier = state.sessions.filter((s) => isEarlier(s) && !pairOf(s));
  // Folded unless nothing runs: then continuing one of them is what one is here for
  const [showEarlier, setShowEarlier] = useState<boolean | null>(null);
  const earlierOpen = showEarlier ?? current.length === 0;
  const Fold = earlierOpen ? ChevronDown : ChevronRight;
  // What the last tidying did, for a few seconds under the bar
  const [tidied, setTidied] = useState<string | null>(null);
  const tidiedLine = (
    <p className="px-3 pb-1.5 text-[11px] text-slate-400" role="status">
      {tidied}
    </p>
  );
  const allPending = usePending(look?.path, state.sessions);
  // A partner that is starting shows in its pair
  const pending = allPending.filter((p) => !pairs.some((pair) => pair.members.some((m) => m.id === p.id)));
  const waiting = useWaiting(state);
  const waits = new Map(waiting.map((s) => [s.id, needsYou(s) ?? undefined]));
  const asking = waiting.filter((s) => needsYou(s) === "asks").length;
  const item = (s: Session, earlier = false, paired = false, pairRole: string | null = null, compact = false) => {
    const tool = state.harnesses.find((h) => h.id === s.harness) ?? harness;
    const wait = waits.get(s.id);
    return (
      <SessionItem
        key={wait ? waitKey(s) : s.id}
        session={s}
        wait={wait}
        earlier={earlier}
        paired={paired}
        pairRole={pairRole}
        compact={compact}
        now={now}
        blockedUntil={blockedUntil(state.usage, s.account, now)}
        onShowFile={onShowFile}
        toolName={tool.name}
        toolShort={tool.shortName}
        projectPath={look?.path}
        projectTool={mine.harness.id}
        aimed={state.attachments.length > 0 && state.target === s.id}
        starting={pending.some((p) => p.id === s.id)}
        review={{ sessions: state.sessions, handovers: state.handovers, repos, harnesses: state.harnesses, usage: state.usage, pairs: state.pairs }}
      />
    );
  };
  // In the order the sessions started: a pair where its first session stands, pairs of sessions not listed (yet) at the end
  const shownPairs = new Set<string>();
  const block = (pair: Pair) => {
    shownPairs.add(pair.id);
    return (
      <PairBlock
        key={pair.id}
        pair={pair}
        sessions={state.sessions}
        handovers={state.handovers}
        repos={repos}
        harnesses={state.harnesses}
        project={look?.path ?? ""}
        pending={allPending.map((p) => p.id)}
        card={(s, role, compact) => item(s, false, true, role, compact)}
        startingRow={(id) => {
          const p = allPending.find((x) => x.id === id);
          return p ? <PendingItem key={p.name} pending={p} projectPath={look?.path} /> : null;
        }}
        onError={(e) => window.alert(String(e))}
      />
    );
  };
  const listed: ReactNode[] = [];
  for (const s of state.sessions) {
    const pair = pairOf(s);
    if (pair && !shownPairs.has(pair.id)) listed.push(block(pair));
    else if (!pair && !isEarlier(s)) listed.push(item(s));
  }
  for (const pair of pairs) if (!shownPairs.has(pair.id)) listed.push(block(pair));
  return (
    // No tint of its own (user, 2026-11-17); a theme with zones colours the column
    <section className="flex min-h-0 flex-col border-b border-line">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <AreaHeader
          title={t("Sessions")}
          count={asking}
          asks={asking > 0}
          hint={plural(asking, "AI session asks you", "AI sessions ask you")}
        />
        {state.sessions.length > 0 || pending.length > 0 || pairs.length > 0 ? (
          // Left as a whole: between two sessions the highlight stays, so nothing flickers on the way
          <div onMouseLeave={() => marks.hover(null)}>
            {listed.length > 0 || pending.length > 0 ? (
              <ul className="flex flex-col gap-1.5 px-2 pb-2">
                {listed}
                {/* Started last, so at the end, where the session will stand once it reports */}
                {pending.map((p) => (
                  <PendingItem key={p.name} pending={p} projectPath={look?.path} />
                ))}
              </ul>
            ) : (
              <p className="px-3 pb-2 text-[12px] text-slate-500">{t("No AI session is at work here right now.")}</p>
            )}
            {earlier.length > 0 && (
              <>
                <div className="flex items-center pr-2">
                  <button
                    type="button"
                    aria-expanded={earlierOpen}
                    onClick={() => setShowEarlier(!earlierOpen)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-semibold tracking-wider text-slate-500 uppercase hover:text-slate-300"
                  >
                    <Fold className="size-3.5" />
                    {t("Earlier")}
                    <span className="font-normal tracking-normal normal-case">{earlier.length}</span>
                  </button>
                  <TidyEarlier sessions={earlier} onDone={setTidied} />
                </div>
                {tidied && tidiedLine}
                {/* The latest first: the one to continue is most often the one that ran last */}
                {earlierOpen && <ul className="flex flex-col gap-1.5 px-2 pb-2">{[...earlier].sort((a, b) => b.last - a.last).map((s) => item(s, true))}</ul>}
              </>
            )}
            {/* When tidying took everything off, the bar goes, the word stays */}
            {tidied && earlier.length === 0 && tidiedLine}
          </div>
        ) : hooks.setups && !hooks.connected ? (
          <div className="px-3 text-[12px] text-slate-300">
            <HookPanel hooks={hooks} harness={harness} heard={state.heard} />
          </div>
        ) : (
          <p className="grid h-full place-items-center px-6 text-center text-slate-500">
            {t("No AI session of {tool} has worked in this project since CodeDeck opened it. Start one in the project's folder: it shows up here with its first step.", { tool: harness.name })}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * A session CodeDeck started in tmux that has not reported yet. Often the tool asks something first
 * (whether to trust the folder) and says nothing until answered; this row makes it visible and
 * reachable: open its terminal, answer, and it turns into a normal session by itself.
 */
function PendingItem({ pending, projectPath }: { pending: Pending; projectPath: string | undefined }) {
  const [failed, setFailed] = useState<string | null>(null);
  const commands = useSessionCommands(projectPath, pending.name);
  const act = (end: boolean) => projectPath && pendingSession(projectPath, pending.name, end).catch((e) => setFailed(String(e)));
  // Without a terminal program the tmux command in the tooltip is the way in
  const terminal = pending.door;
  return (
    <li className="group/pending flex items-center gap-2.5 rounded-md py-2 pr-2.5 pl-2.5 hover:bg-raised/40">
      {/* Its sign opens its terminal, as a session's sign goes to it (user, 2026-11-30) */}
      <button
        type="button"
        disabled={!terminal}
        onClick={() => void act(false)}
        title={terminal ? t("Open it in a terminal, answer, and leave with Ctrl+B, D") : undefined}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-500/60 text-slate-400 enabled:hover:bg-overlay-hover enabled:hover:text-slate-100"
      >
        <Loader className="size-4 animate-spin [animation-duration:2.5s]" />
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2">
          {/* Started for a handover: what for, from the first second (docs/ARBEITSMODI.md 5) */}
          <span className="min-w-0 truncate font-medium text-slate-100">{pending.subject ?? (pending.ready ? t("Ready") : t("Starting…"))}</span>
          {pending.role && <RoleChip role={pending.role} className="ml-auto" />}
          {/* At first it starts; a tool silent for long most likely asks something */}
          {/* A guess, so a coloured word, not the amber pill of a real question */}
          <span className={`${pending.role ? "" : "ml-auto"} flex shrink-0 items-center gap-1.5 rounded-full px-2 py-px text-[11px] font-medium ${pending.waits ? "text-changed" : PILL.quiet}`}>
            {pending.ready ? t("waits for your prompt") : pending.waits ? t("may be asking") : t("starting")}
          </span>
        </span>
        <span className="truncate text-[12px] text-slate-400">
          {pending.ready
            ? t("Write your first prompt in its terminal: it reports only then.")
            : pending.waits
              ? t("Nothing reported yet: it may ask a question, e.g. whether to trust the folder.")
              : t("It reports in a moment")}
        </span>
        {/* As every session: where it runs, the tools on the right while the mouse is on it */}
        <span className="flex h-[22px] items-center gap-1.5 text-[11px] text-slate-500">
          <span title={t("Runs in tmux ({name}). Attach with: tmux attach -t {name}", { name: pending.name })} className="flex h-[18px] shrink-0 items-center rounded border border-line px-1 leading-none text-slate-300">
            tmux
          </span>
          <span className="flex-1" />
          <HoverTools show="group-hover/pending:flex">
            {terminal && <Tool icon={SquareTerminal} label={t("Open it in a terminal, answer, and leave with Ctrl+B, D")} hint={t("Also: click its sign")} onClick={() => void act(false)} />}
            {commands?.start && <Tool icon={Copy} label={t("Copy how it was started")} says={commands.tool ?? commands.start} onClick={() => void navigator.clipboard.writeText(commands.start!)} />}
            <ToolGap />
            <Tool icon={Power} danger label={t("End this AI session (nothing is lost; it never began)")} says={commands?.stop} onClick={() => void act(true)} />
          </HoverTools>
        </span>
        {failed && <span className="selectable text-[11px] text-problem">{failed}</span>}
      </span>
    </li>
  );
}

/** Two lines per session: who and in which state, then the one thing that counts. The rest folds out. */
/**
 * In the closed card: the attachments are meant for this session, or when it last got some. So
 * whether they arrived where they should needs no unfolding.
 */
function Receipt({ session: s, aimed }: { session: Session; aimed: boolean }) {
  if (aimed) {
    return (
      <span title={t("Your attachments go with its next prompt")} className="flex h-[18px] shrink-0 items-center gap-1 rounded border border-brand/50 px-1 leading-none text-brand-soft">
        <Paperclip className="size-3 shrink-0" />
        {t("next prompt")}
      </span>
    );
  }
  // The start rules are not attachments: what counts is what the user attached
  const last = s.received.find((r) => r.labels.some((l) => l !== "Start rules"));
  if (!last) return null;
  return (
    <span
      title={t("Got your attachments at {time}: {what}", { time: time(last.at), what: last.labels.filter(Boolean).map(known).join(", ") })}
      className="flex shrink-0 items-center gap-0.5 text-slate-400 tabular-nums"
    >
      {/* The time is in the tooltip: on the card the receipt says only that it arrived */}
      <Paperclip className="size-3 shrink-0" />
      <Check className="-ml-0.5 size-3 shrink-0 text-added" />
    </span>
  );
}

/**
 * One session, as a card: who and in which state; what counts now (the question and what it is
 * about, the turn's last words, the step it works on); then the way into it. `wait`: it waits for
 * you (asks, or finished a turn you have not seen) and stands out, raised; it keeps its place.
 */
/** Tidies up "Earlier": takes off the list what demonstrably no longer runs, outside tmux or with
 * its tmux pane gone. Like "Remove from list", nothing is deleted: the conversation stays with the
 * tool and can be continued from there, and a session that reports again comes back by itself. */
function TidyEarlier({ sessions, onDone }: { sessions: Session[]; onDone: (said: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const tidy = async () => {
    setBusy(true);
    window.clearTimeout(timer.current);
    let said: string;
    try {
      const { removed, kept } = await tidySessions(sessions.map((s) => s.id));
      said =
        removed.length === 0
          ? t("Nothing to tidy up: every session here may still run.")
          : kept.length === 0
            ? t("Took {sessions} off the list.", { sessions: plural(removed.length, "session") })
            : t("Took {sessions} off the list. Staying because they may still run: {kept}.", { sessions: plural(removed.length, "session"), kept: kept.length });
    } catch (e) {
      said = `${t("Could not tidy up:")} ${String(e)}`;
    }
    setBusy(false);
    onDone(said);
    timer.current = window.setTimeout(() => onDone(null), 6000);
  };
  return (
    <Tooltip
      content={
        <ToolTipBody
          label={t("Tidy up")}
          says={t("Takes sessions off this list that no longer run and have no tmux session left. Nothing is deleted: a session comes back when it reports again.")}
        />
      }
    >
      <button type="button" disabled={busy} onClick={() => void tidy()} className="action-text flex items-center gap-1 px-1 text-[11px] text-slate-500 disabled:opacity-50">
        <Eraser className="size-3.5" />
        {t("Tidy up")}
      </button>
    </Tooltip>
  );
}

function SessionItem({ session: s, wait, earlier = false, paired = false, pairRole = null, compact = false, now, blockedUntil: reset, onShowFile, toolName, toolShort, projectPath, projectTool, aimed, starting, review }: { session: Session; wait?: "asks" | "done"; earlier?: boolean; paired?: boolean; pairRole?: string | null; compact?: boolean; now: number; blockedUntil: number | null; onShowFile: (path: string) => void; toolName: string; toolShort: string; projectPath: string | undefined; projectTool: string; aimed: boolean; starting: boolean; review?: { sessions: Session[]; handovers: Handover[]; repos: RepoStatus[]; harnesses: HarnessInfo[]; usage: AccountUsage[]; pairs: Pair[] } }) {
  const [open, setOpen] = useState(false);
  const [partnering, setPartnering] = useState(false);
  // Two lines until opened: under "Earlier", and the member of a pair that is not at it (the same card, folded)
  const folded = (earlier || compact) && !open;
  const [renaming, setRenaming] = useState(false);
  const marks = useSessionMarks();
  const mark = markOf(s, marks.of(s.id));
  const Chevron = open ? ChevronDown : ChevronRight;
  // Its account's limit is used up: it cannot go on before the reset, whatever else it says
  const blocked = reset !== null && s.status !== "ended";
  const status = blocked ? { words: t("waits for reset"), when: resetAt(reset, Date.now(), LOCALE), at: null, tone: "problem" as Tone } : statusWords(s, now);
  const when = status.when ? (
    <span title={status.at !== null ? t("since {time}", { time: time(status.at) }) : undefined} className="shrink-0 text-[11px] tabular-nums text-slate-500">
      {status.when}
    </span>
  ) : null;
  // Not started by CodeDeck: it cannot be stopped or restarted from here, so it says where it comes from
  const byHand = s.status !== "ended" && !s.place?.launched;
  // Sent to the background, it goes on there: continuing it here would split it a second time
  // What is offered comes from the backend (`doors`, `actions`: tool × computer × place × who
  // started it, docs/SITZUNGEN-PRUEFUNG.md K2); nothing here decides it again
  const canResume = s.actions.includes("continue") && !!projectPath;
  const terminalDoor = s.doors.some(isTerminalDoor);
  const background = !!s.place?.background && s.status !== "ended";
  // As in the project list: a double click goes to it (Desktop where reachable there, else its
  // terminal), a middle click always to its terminal
  const [failed, setFailed] = useState<string | null>(null);
  const fail = (e: unknown) => {
    setFailed(String(e));
    setTimeout(() => setFailed(null), 6000);
  };
  const door = s.doors[0] === undefined ? null : s.doors[0] === "desktop" ? "desktop" : "terminal";
  const go = (to: "desktop" | "terminal" | "auto") => {
    if (!projectPath || canResume || (to === "terminal" && !terminalDoor) || (to === "auto" && !door)) return;
    setFailed(null);
    openSession(projectPath, s.id, to).catch(fail);
  };
  const [resuming, setResuming] = useState(false);
  const resume = () => {
    if (!projectPath || resuming || !canResume) return;
    setFailed(null);
    setResuming(true);
    // Its "Starting…" row shows at once; the card turns live when the session reports
    resumeSession(projectPath, s.id)
      .catch(fail)
      .finally(() => setTimeout(() => setResuming(false), 4000));
  };
  // One place, one effect (user, 2026-11-30): its sign goes to it, its title renames it, the chevron folds it;
  // elsewhere a click does nothing, so text can be marked and copied. No double click
  const canGo = !!door && !canResume && s.status !== "ended";
  const head = headline(s);
  const about = askedAbout(s);
  // What it said at the end counts more than how many files it wrote; not while it works on the next
  const report = s.status !== "working" && s.status !== "waiting" ? s.report : null;
  const finished = s.status === "idle" && s.turnDone != null && s.touched.length > 0;
  const tmuxName = s.status !== "ended" ? (s.place?.tmux?.session ?? undefined) : undefined;
  const commands = useSessionCommands(projectPath, tmuxName);
  // Only what CodeDeck started: a tmux session the user made would end with all that runs in it
  const canRestart = s.actions.includes("restart") && !!projectPath;
  const canStop = s.actions.includes("stop") && !!projectPath;
  // Not while its process is known to run: it must stay in sight, or one could never find it again
  // to write its next prompt (user, 2026-11-17). Where the process is not known (a session seen in
  // its log only) CodeDeck cannot promise anything, so it may go
  const removable = s.status === "ended" || s.alive !== true;
  // What is needed now and then: in the ⋯ of the toolbar and on the right mouse button
  const menu = useContextMenu();
  const openMenu = (e: React.MouseEvent) =>
    menu.open(e, titleOf(s), [
      {
        icon: Pencil,
        label: t("Rename"),
        run: () => setRenaming(true),
      },
      // A partner for a session at work (docs/ARBEITSMODI.md 4): not for one in a pair, nor for a reviewer or planner itself
      ...(!paired && review && projectPath && s.status !== "ended" && s.capabilities.liveStatus && s.role !== "reviewer" && s.role !== "planner"
        ? [{ icon: Link2, label: t("Partner …"), hint: t("work on as a pair"), run: () => setPartnering(true) }]
        : []),
      ...(commands?.start ? [{ icon: Copy, label: t("Copy how it was started"), run: () => void navigator.clipboard.writeText(commands.start!) }] : []),
      {
        icon: X,
        label: t("Remove from list"),
        disabled: !removable,
        why: t("Not while it runs: it comes back by itself with its next step anyway"),
        run: () => forgetSession(s.id),
      },
    ]);
  return (
    <li
      // On the list: what belongs to this session stands out on the trail and in the file list
      onMouseEnter={() => marks.hover(s.id)}
      onContextMenu={openMenu}
      // `data-event`: a theme can make the reason stand out in its colour (docs/STYLING.md, `events`)
      data-event={wait === "asks" ? "waiting" : wait}
      className={`group/session @container/card rounded-md ${
        wait
          ? `event-row wait-card bg-raised ${wait === "asks" ? "wait-card-asks" : ""} ${waitsSince(s) > OPENED_AT ? "attention-new" : ""}`
          : open || paired
            ? "bg-raised/60"
            : "hover:bg-raised/40"
      }`}
    >
      <div className="flex min-w-0 items-start gap-2.5 py-2 pr-2.5 pl-2.5 text-left">
        {/* The badge stands alone, large; a click goes to the session (desktop app, else terminal), a middle
            click to its terminal. An ended one is continued only by its button: a click must not start a process */}
        {canGo ? (
          <GoBadge
            mark={mark}
            large
            title={terminalDoor ? t("Go to it ({door}) · middle click: terminal", { door: door === "desktop" ? t("desktop app") : t("terminal") }) : t("Open in the desktop app")}
            onGo={() => go("auto")}
            onTerminal={terminalDoor ? () => go("terminal") : undefined}
          />
        ) : (
          <span className={`mt-0.5 ${s.status === "ended" ? "opacity-60" : ""}`}>
            <SessionBadge mark={mark} large />
          </span>
        )}
        <span className="selectable flex min-w-0 flex-1 cursor-text flex-col gap-1">
          <span className="flex items-center gap-2">
            {/* The title renames it, in place, without a pencil (user, 2026-11-30: calmer, and the chevron stays easy to hit) */}
            {renaming ? (
              <TitleField session={s} onDone={() => setRenaming(false)} />
            ) : (
              <button
                type="button"
                onClick={() => setRenaming(true)}
                title={t("Rename")}
                className={`action-text min-w-0 truncate text-left font-medium ${s.status === "ended" ? "text-slate-300" : "text-slate-100"}`}
              >
                {titleOf(s)}
              </button>
            )}
            {/* Beside the title, where one looks: the card folds out (a line of its own cost a row per card) */}
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              title={open ? t("Fold in") : t("Fold out: plan, files, context and controls")}
              className="-ml-1.5 shrink-0 rounded p-0.5 text-slate-500 hover:bg-overlay-hover hover:text-slate-200"
            >
              <Chevron className="size-3.5" />
            </button>
            {/* The role as a chip beside the state, where one looks for what it does (user, 2026-11-29:
                beside the mark it was too present, as a quiet word too faint) */}
            {/* In a pair both sides wear their role, the coder too (user, 2026-11-30) */}
            {(s.role ?? pairRole) && <RoleChip role={(s.role ?? pairRole)!} className="ml-auto" />}
            <span
              title={status.at !== null ? t("since {time}", { time: time(status.at) }) : undefined}
              // A finished turn you saw is no event any more: quiet, as the pill
              data-event={blocked ? "blocked" : s.status === "idle" && s.turnDone != null && s.capabilities.liveStatus ? (s.seen ? "idle" : "done") : s.status}
              className={`event-chip ${s.role ?? pairRole ? "" : "ml-auto"} flex shrink-0 items-center gap-1.5 rounded-full px-2 py-px text-[11px] font-medium whitespace-nowrap ${PILL[status.tone]}`}
            >
              <StatusDot status={s.status} />
              {s.status === "working" && s.role ? roleWorking(s.role) : status.words}
            </span>
          </span>
          {/* A session of another project (umbrella above or below): the badge's corner, in words */}
          {mark.elsewhere && (
            <span className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <span
                aria-hidden
                style={mark.elsewhere.where === "below" ? { background: mark.elsewhere.color } : { borderColor: mark.elsewhere.color }}
                className={`size-2 shrink-0 rounded-full ${mark.elsewhere.where === "above" ? "border-[1.5px]" : ""}`}
              />
              {otherLine(mark.elsewhere.where, mark.elsewhere.name)}
            </span>
          )}
          {/* What counts now, in full width: the question and what it is about; the turn's last words; the step.
              Under "Earlier" a card is two lines until it is opened: ten old sessions must not fill the column */}
          {/* What it does for a handover, and where that stands (docs/ARBEITSMODI.md 5) */}
          {review && !paired && !folded && <HandoverLine session={s} sessions={review.sessions} handovers={review.handovers} project={projectPath} />}
          {/* Where its review stands is a state, not an action: up here, not among the buttons below
              (user, 2026-11-30: the foot grew too wide) */}
          {s.role !== "reviewer" && !paired && review && projectPath && !folded && (
            <span className="-ml-1 flex">
              <DialogueBadge session={s} sessions={review.sessions} handovers={review.handovers} project={projectPath} words />
            </span>
          )}
          {folded ? null : s.status === "waiting" ? (
            <span className="flex flex-col gap-1 text-[12px]">
              {/* Not amber as well: frame, pill and "Answer" call already (four times amber per card was too loud) */}
              <span className="line-clamp-2 text-slate-200">{s.message ?? t("Waits for your answer")}</span>
              {about && <code title={about} className="selectable line-clamp-2 rounded bg-base/70 px-1.5 py-0.5 font-mono text-[11px] break-all text-slate-200">{about}</code>}
            </span>
          ) : report ? (
            <span title={report} className={`line-clamp-3 text-[12px] ${wait ? "text-slate-200" : "text-slate-400"}`}>
              {report}
            </span>
          ) : (
            <span className="truncate text-[12px] text-slate-400">{head.text}</span>
          )}
          {/* Sent to the background, the conversation goes on under another session: both say so */}
          {s.movedTo && <Related id={s.movedTo} words={t("Goes on in the background as")} />}
          {s.continues && <Related id={s.continues} words={t("Continues")} />}
          {/* Who works there, on every card (U13.0): with several accounts and models at once one must not guess.
              A line of its own: the foot has no room left in a narrow column (user, 2026-11-30) */}
          {/* The time with them, at the end of the line: the foot keeps its room for the buttons (user, 2026-11-30) */}
          {!folded && (
            <span className="flex min-w-0 items-center gap-2">
              <Who session={s} toolShort={toolShort} />
              <span className="flex-1" />
              {when}
            </span>
          )}
          {/* The way into it, always in sight; the rarer tools while the mouse is on it. One height with or
              without them, so nothing moves */}
          <span className="flex h-[22px] min-w-0 items-center gap-1.5 overflow-hidden text-[11px] text-slate-500">
            {folded && when}
            {background && (
              // Why there is no terminal to go back to: its tool keeps it, a terminal opens it there
              <span
                title={t("Runs in the background, without a terminal. “Terminal” opens it there; it keeps running when you leave.")}
                className="flex h-[18px] shrink-0 items-center gap-1 rounded border border-ai/40 px-1 leading-none text-ai"
              >
                <Layers className="size-3 shrink-0" />
                {/* Narrow column: the sign alone, so "Answer" is never cut off (its title says the rest) */}
                <span className="hidden @[20rem]/card:inline">{t("in the background")}</span>
              </span>
            )}
            {finished && (
              <button
                type="button"
                onClick={(e) => (e.stopPropagation(), showTurnOf(s.id))}
                onDoubleClick={(e) => e.stopPropagation()}
                title={t("Show what this turn changed, under Changes")}
                className="flex h-[20px] shrink-0 items-center gap-1 rounded px-1 text-slate-300 hover:bg-overlay-hover hover:text-slate-50"
              >
                <GitCompareArrows className="size-3.5 shrink-0" />
                {/* One short word, so it fits beside "Review it" in a narrow column (user, 2026-11-30) */}
                <span>{t("Turn")}</span>
              </button>
            )}
            {/* A reviewer whose turn ended: its findings, and the way back with them */}
            {s.status === "idle" && s.turnDone != null && review && projectPath && <Outcome session={s} review={review} project={projectPath} onError={fail} />}
            {/* The relay: its account runs out, or it may give the work back (docs/ARBEITSMODI.md 4) */}
            {review && projectPath && (
              <RelayButton session={s} repos={review.repos} usage={review.usage} sessions={review.sessions} handovers={review.handovers} harnesses={review.harnesses} project={projectPath} onError={fail} />
            )}
            {/* Where its review dialogue stands, if anyone reviewed its work */}
            {/* A reviewer's own turn is reviewed by nobody: its findings go back instead */}
            {/* At every finished turn, not only one CodeDeck saw files in: a turn may write with the shell alone */}
            {s.status === "idle" && s.turnDone != null && review && projectPath && s.role !== "reviewer" && s.role !== "planner" && !paired && <ReviewButton source={{ kind: "session", session: s }} sessions={review.sessions} handovers={review.handovers} repos={review.repos} harnesses={review.harnesses} project={projectPath} onError={fail} />}
            <Receipt session={s} aimed={aimed} />
            <span className="flex-1" />
            <HoverTools show="group-hover/session:flex group-has-[:focus-visible]/session:flex" open={!!menu.element}>
              {s.doors.length > 0 && (
                <>
                  {s.doors.includes("desktop") && <Tool icon={Monitor} label={t("Open in the desktop app")} hint={door === "desktop" ? t("Also: click its sign") : undefined} onClick={() => go("desktop")} />}
                  {terminalDoor && <Tool icon={SquareTerminal} label={t("Open in a terminal")} hint={t("Also: middle-click its sign")} onClick={() => go("terminal")} />}
                </>
              )}
              {/* What changes its process, apart; only in tmux, and not while it works */}
              {(canRestart || canStop) && (
                <>
                  <ToolGap />
                  {canRestart && <Tool icon={RotateCcw} label={t("Restart: same conversation, fresh process")} says={commands?.stop && commands.start ? `${commands.stop}\n${commands.start}` : undefined} onClick={() => void stopSession(projectPath!, s.id, true).catch(fail)} />}
                  {canStop && <Tool icon={Power} danger label={t("Stop (the conversation is kept and can be continued)")} says={commands?.stop} onClick={() => void stopSession(projectPath!, s.id, false).catch(fail)} />}
                </>
              )}
              {wait === "done" && (
                <>
                  <ToolGap />
                  <Tool icon={Check} label={t("Seen: put aside until its next turn")} onClick={() => putAside(s)} />
                </>
              )}
              {/* A gap only after something: alone, the menu needs no line before it */}
              {(s.doors.includes("desktop") || terminalDoor || canRestart || canStop || wait === "done") && <ToolGap />}
              <Tool icon={Ellipsis} label={t("More (also right click)")} onClick={(e) => openMenu(e)} />
            </HoverTools>
            {canResume ? (
              <button
                type="button"
                disabled={resuming}
                onClick={(e) => (e.stopPropagation(), resume())}
                onDoubleClick={(e) => e.stopPropagation()}
                // Once started, a click shows its terminal (the backend starts no second process): the
                // tool may wait for an answer there before it reports
                title={starting ? t("Already being continued in tmux: opens its terminal") : t("Continue this conversation in a new process, in tmux")}
                className="flex h-[20px] shrink-0 items-center gap-1 rounded border border-line px-1.5 leading-none font-medium text-slate-300 hover:bg-overlay-hover hover:text-slate-50 disabled:opacity-60"
              >
                {resuming || starting ? <Loader className="size-3 shrink-0 animate-spin" /> : <Play className="size-3 shrink-0" />}
                {starting ? t("Starting…") : t("Continue")}
              </button>
            ) : s.noContinue ? (
              // Said, not a button that is missing without a word
              <span
                title={
                  s.noContinue === "noTmux"
                    ? t("This conversation could be continued in tmux, but tmux was not found on this computer (see About CodeDeck)")
                    : s.noContinue === "noTerminal"
                      ? t("No terminal program was found on this computer (see About CodeDeck)")
                      : t("Its AI tool cannot continue a conversation from here")
                }
                className="shrink-0 text-[11px] text-slate-500"
              >
                {s.noContinue === "noTmux" ? t("needs tmux to continue") : s.noContinue === "noTerminal" ? t("no terminal found") : t("cannot continue here")}
              </span>
            ) : !door && !s.noDoor ? null : !door ? (
              // No way in from here on this computer (e.g. its own terminal under Wayland): said, not offered
              s.noDoor === "noTerminal" ? (
                <span title={t("No terminal program was found on this computer (see About CodeDeck)")} className="shrink-0 text-[11px] text-slate-500">
                  {t("no terminal found")}
                </span>
              ) : (
                <span title={t("CodeDeck cannot bring this AI session's window to the front on this computer: switch to it where it runs")} className="shrink-0 text-[11px] text-slate-500">
                  {t("in its own terminal")}
                </span>
              )
            ) : (
              // Going in is a double click; the tools on hover hold the same ways as buttons. So at rest only
              // a marker says what the double click does (user, 2026-11-24: the button was unusable under
              // the hover tools). While it asks, "Answer" stays a button: it is what the card waits for
              s.status === "waiting" ? (
                <button
                  type="button"
                  onClick={(e) => (e.stopPropagation(), go("auto"))}
                  onDoubleClick={(e) => e.stopPropagation()}
                  title={door === "desktop" ? t("Open in the desktop app") : background ? t("Open it in a terminal; it keeps running in the background") : t("Open in a terminal")}
                  className="flex h-[20px] shrink-0 items-center gap-0.5 rounded bg-changed px-1.5 leading-none font-medium text-[var(--sx-on-warn,var(--color-base))] group-hover/session:hidden group-has-[:focus-visible]/session:hidden hover:brightness-110"
                >
                  {t("Answer")}
                  <ArrowUpRight className="size-3 shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => go("auto")}
                  title={door === "desktop" ? t("Open in the desktop app") : t("Open in a terminal")}
                  // The labelled way beside the sign: something to click, so it looks like it on hover
                  className="flex h-[18px] shrink-0 items-center gap-1 rounded px-0.5 leading-none text-slate-500 group-hover/session:hidden group-has-[:focus-visible]/session:hidden hover:bg-overlay-hover hover:text-slate-200"
                >
                  {door === "desktop" ? <Monitor className="size-3 shrink-0" /> : <SquareTerminal className="size-3 shrink-0" />}
                  <span className="hidden @[17rem]/card:inline">{door === "desktop" ? t("Desktop") : t("Terminal")}</span>
                </button>
              )
            )}
          </span>
        </span>
      </div>
      {failed && <p className="selectable px-3 pb-1.5 pl-[54px] text-[11px] text-problem">{failed}</p>}
      {menu.element}
      {partnering && review && projectPath && (
        <PartnerDialog session={s} sessions={review.sessions} pairs={review.pairs} handovers={review.handovers} repos={review.repos} harnesses={review.harnesses} project={projectPath} onError={fail} onClose={() => setPartnering(false)} />
      )}
      {open && (
        <div className="pr-3 pb-2 pl-[54px] text-[12px]">
          {/* Only what the card does not say already */}
          {s.prompt && head.from !== "prompt" && <p className="line-clamp-3 text-slate-400 italic">“{s.prompt}”</p>}
          {s.touched.length > 0 && (
            <ul className="mt-1.5 flex flex-col">
              {s.touched.map((touch) => (
                <li key={touch.path}>
                  <button
                    type="button"
                    onClick={() => onShowFile(touch.path)}
                    className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left font-mono text-[11px] text-slate-400 hover:bg-overlay-hover hover:text-slate-100"
                  >
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: mark.color }} />
                    <span className="truncate">{touch.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {s.received.length > 0 && (
            <div className="mt-1.5">
              <div className="text-[11px] text-slate-500">{t("Got from CodeDeck")}</div>
              <ul className="flex flex-col">
                {s.received.map((r, i) => (
                  <li key={i} className="flex gap-2 px-1 py-0.5 text-[11px] text-slate-400">
                    <span className="shrink-0 text-slate-500 tabular-nums">{time(r.at)}</span>
                    <Paperclip className="mt-0.5 size-3 shrink-0 text-slate-500" />
                    <span className="min-w-0">{r.labels.filter(Boolean).map(known).join(", ") || t("attachments")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* What one looks up, one fact a line: nothing breaks word by word in a narrow column. Set apart by
              a faint dotted line, quieter than the hairlines between the sessions */}
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 border-t border-dotted border-line/60 pt-1.5 text-[11px]">
            {/* What kind of session it is: rarely what one looks for, so here rather than on the card */}
            {(byHand || s.place) && (
              <Fact label={t("Kind")}>
                <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
                  {byHand && (
                    <span
                      title={`${t("by hand")} · ${toolName}: ${t("Started outside CodeDeck: it ends where it runs")}`}
                      className="flex h-[18px] shrink-0 items-center gap-1 rounded border border-dashed border-slate-500/60 px-1 leading-none text-slate-300"
                    >
                      <User className="size-3 shrink-0" />
                      {/* The tool only when it is not the project's own */}
                      {s.harness !== projectTool ? toolShort : t("by hand")}
                    </span>
                  )}
                  <Place session={s} />
                </span>
              </Fact>
            )}
            <Fact label={t("Folder")}>{s.cwd === "" ? t("project root") : s.cwd}</Fact>
            <Fact label={t("Last step")}>
              {time(s.last)}
              {s.step && ` · ${s.step}`}
            </Fact>
            {commands && (
              <Fact label={t("Started with")}>
                <StartCommand commands={commands} />
              </Fact>
            )}
          </dl>
        </div>
      )}
    </li>
  );
}

/** Another session this one belongs to (sent to the background, or split off from), by its badge and
 *  title; the mouse on it shows what is that session's on the trail and in the file list. */
function Related({ id, words }: { id: string; words: string }) {
  const marks = useSessionMarks();
  const mark = marks.of(id);
  return (
    <span onMouseEnter={(e) => (e.stopPropagation(), marks.hover(id))} className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-400">
      <Layers className="size-3 shrink-0 text-ai" />
      <span className="shrink-0">{words}</span>
      {mark ? (
        <>
          <SessionBadge mark={mark} />
          <span className="min-w-0 truncate text-slate-300">{mark.title ?? t("Session {id}", { id: shortId(id) })}</span>
        </>
      ) : (
        <span className="text-slate-300">{t("Session {id}", { id: shortId(id) })}</span>
      )}
    </span>
  );
}

/** Where the session runs, as far as it said: in tmux (CodeDeck can stop and restart it there if it started it; the
 *  name in the tooltip), and the blue mark when it is reachable from another device or the browser. */
function Place({ session: s }: { session: Session }) {
  const place = s.place;
  if (!place || s.status === "ended") return null;
  const tmux = place.tmux;
  return (
    <>
      {tmux && (
        // A word, not the terminal icon: that one is the tool that opens a terminal. That it runs in
        // tmux counts; its name is in the tooltip
        <span title={t("Runs in tmux ({name}). Attach with: tmux attach -t {name}", { name: tmux.session ?? tmux.pane })} className="flex h-[18px] shrink-0 items-center rounded border border-line px-1 leading-none text-slate-300">
          tmux
        </span>
      )}
      {place.remote && (
        <button
          type="button"
          title={t("Reachable from another device or the browser right now. Opens {link}", { link: place.remote })}
          aria-label={t("reachable from anywhere")}
          onClick={(e) => {
            e.stopPropagation();
            void openUrl(place.remote!);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          className="flex shrink-0 text-ai hover:text-slate-100"
        >
          <Radio className="size-3.5" />
        </button>
      )}
    </>
  );
}

/** One line of a session's details: a quiet label, then the value, which may wrap. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-400">{children}</dd>
    </>
  );
}

/**
 * Who works in a session: its account (mark and name, as set under Settings → Coding agents) and the model of its
 * latest answer, read from its log, so a `/model` in the session shows after its next answer. Without a known
 * account the tool's name stands in.
 */
function Who({ session: s, toolShort }: { session: Session; toolShort: string }) {
  const accounts = useAccounts();
  const look = s.account ? accountLook(accounts, s.account) : null;
  if (!look && !s.model) return null;
  const name = look?.name ?? toolShort;
  return (
    // Too narrow for both, the account's name gives way first: the mark still tells the account
    <span title={[s.account ? `${name} (${s.account})` : name, s.model].filter(Boolean).join(" · ")} className="flex min-w-0 items-center gap-1 text-[11px] text-slate-400">
      {look && (
        <span className="flex shrink-0">
          <AccountMark account={look} size={12} />
        </span>
      )}
      <span className="min-w-0 shrink-[100] truncate">{name}</span>
      {s.model && (
        <>
          <span className="shrink-0 text-slate-600">·</span>
          <span className="min-w-0 truncate">{s.model}</span>
        </>
      )}
    </span>
  );
}

/** The user's title and short name for a session; they stay with it in this project. */
/**
 * A session's title, edited where it stands: Enter or leaving the field keeps it, Escape leaves it as it
 * was; emptied, the session goes back to the title its coding agent gave it.
 */
function TitleField({ session: s, onDone }: { session: Session; onDone: () => void }) {
  const [title, setTitle] = useState(s.title ?? "");
  const done = useRef(false);
  const keep = () => {
    if (done.current) return;
    done.current = true;
    const value = title.trim();
    // Unchanged, or emptied while it has its own title anyway: nothing to do
    const same = value === (s.title ?? "") || (!value && !s.renamed);
    if (same) return onDone();
    void renameSession(s.id, value || null, s.short).finally(onDone);
  };
  return (
    <input
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      aria-label={t("Title")}
      placeholder={t("Empty: the coding agent's own title")}
      value={title}
      onChange={(e) => setTitle(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") keep();
        if (e.key === "Escape") {
          done.current = true;
          onDone();
        }
      }}
      onBlur={keep}
      className="min-w-0 flex-1 rounded border border-line bg-base px-1 py-px font-medium text-slate-100 outline-none focus:border-ai"
    />
  );
}

/* ── Next prompt: what is attached to it, only when asked ──────────────────── */

/** The context window the token meter measures against. */
const CONTEXT_TOKENS = 200_000;

/**
 * The summary of the next prompt, always in sight, like a small dashboard: how many files, changes,
 * comments and hints are attached, what reading the files costs, who it is for, and the receipt once
 * a session took it. The items themselves are in the Next prompt view, one click away. Files can be
 * dropped here.
 */
function NextPrompt({ assistant, onPin, openPrompt, onOpenPrompt }: Props & { openPrompt: string | null; onOpenPrompt: (name: string | null) => void }) {
  const now = useNow();
  const [over, setOver] = useState(false);
  const kinds = useAttachedKinds();
  const count = kinds.files + kinds.changes + kinds.comments + kinds.hints + kinds.plan;
  const share = Math.min(1, kinds.tokens / CONTEXT_TOKENS);
  // Coloured only when it is much: a quarter of the context and more
  const tokenTone = share > 0.5 ? "text-problem" : share > 0.25 ? "text-changed" : "text-slate-500";
  const { connected } = useConnections();
  const marks = useSessionMarks();
  // What is offered follows the tool's capabilities, never its name
  const { shortName, name, capabilities } = projectHarness(assistant);
  const attaches = capabilities.attach === "withNextPrompt";
  const pins = files.use();
  const { delivered } = assistant;
  // Each count carries the icon of the place where such things are attached, so it says where
  // they come from; the tooltip says it in words
  const tiles: [number, string, LucideIcon, string][] = [
    [kinds.files, "file", Paperclip, t("Files, folders and passages: the paperclip in the file list")],
    [kinds.changes, "change", GitCompareArrows, t("Changes of a turn, commit or file: the paperclip in Changes")],
    [kinds.comments, "line comment", MessageSquare, t("Comments on diff lines: the speech bubble at a line in Changes")],
    [kinds.hints, "hint", AtSign, t("@ai hints from your files: the paperclip in the Workbench")],
    [kinds.plan, "plan entry", MapIcon, t("Steps and tasks from your planning files: the paperclip at the plan in the Workbench")],
  ];

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const data = e.dataTransfer.getData(DRAG_TYPE);
    if (data) onPin(JSON.parse(data) as Entry);
  };

  return (
    <section
      data-tour="next"
      className={`flex min-h-0 flex-col transition-shadow ${over ? "shadow-[inset_0_0_0_1px_var(--color-ai)]" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <AreaHeader title={t("Next prompt")}>
        {count > 0 && (
          <button
            type="button"
            title={t("Remove everything: files, changes, line comments and hints")}
            aria-label={t("Clear the next prompt")}
            onClick={() => [files, changes, notes, markers].forEach((part) => part.clear())}
            className="flex items-center gap-0.5 rounded px-1 text-[11px] text-slate-400 hover:bg-raised hover:text-slate-100"
          >
            <Eraser className="size-3.5" /> {t("Clear")}
          </button>
        )}
        <button
          type="button"
          onClick={() => openView("next")}
          className="flex items-center gap-0.5 rounded px-1 text-[11px] text-slate-400 hover:bg-raised hover:text-slate-100"
        >
          {t("Open")} <ArrowUpRight className="size-3.5" />
        </button>
      </AreaHeader>

      <div className={`flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pt-0.5 pb-2 ${openPrompt ? "max-h-[30%] flex-none" : "max-h-[35vh] flex-none"}`}>
        {/* Who it is for comes first: the numbers below read as what goes to them */}
        {count > 0 && attaches && assistant.held && <ChooseTarget state={assistant} />}
        {count > 0 && attaches && !assistant.held && (
          <div className="flex flex-col gap-1 text-[12px] text-slate-400">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0">{t("For")}</span>
              <AttachTarget state={assistant} className="min-w-0 flex-1" />
            </div>
            <TargetLost state={assistant} />
            {!connected && <span className="text-changed">{t("Not connected: nothing reaches {tool} (status bar).", { tool: name })}</span>}
          </div>
        )}

        {/* What is attached, one narrow line: only the kinds there are. The sum stands at the tab already */}
        {count > 0 && (
          <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
            {tiles
              .filter(([n]) => n > 0)
              .map(([n, noun, Icon, hint]) => (
                <Tooltip key={noun} className="flex min-w-0" content={<span>{hint}</span>}>
                  <button
                    type="button"
                    onClick={() => openView("next")}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] text-slate-400 hover:bg-raised/70 hover:text-slate-200"
                  >
                    <Icon className="size-3.5 text-slate-500" />
                    <span className="text-slate-200">{noun === "plan entry" ? plural(n, noun, "plan entries") : plural(n, noun)}</span>
                  </button>
                </Tooltip>
              ))}
            {/* What reading the files costs, in words on the same line: a bar of a few percent said nothing */}
            {kinds.files > 0 && (
              <Tooltip className="flex min-w-0" content={<T text="about {tokens} tokens if {tool} reads all files" tokens={formatTokens(kinds.tokens)} tool={shortName} />}>
                <span className={`px-1 text-[12px] tabular-nums ${tokenTone}`}>≈ {formatTokens(kinds.tokens)}</span>
              </Tooltip>
            )}
          </div>
        )}

        {/* Nothing attached: one line, the receipt of what went out last, else how to attach */}
        {count === 0 && delivered && !over && (
          <p className="flex items-start gap-1.5 text-[12px] text-slate-300">
            <Check className="mt-0.5 size-3.5 shrink-0 text-added" />
            <span className="min-w-0">
              <T
                text="Sent at {time} to {who}"
                time={time(delivered.at)}
                who={
                  <>
                    {marks.of(delivered.session) && <SessionBadge mark={marks.of(delivered.session)!} className="mx-0.5 align-[-2px]" />}
                    {marks.of(delivered.session)?.title ?? t("session {id}", { id: shortId(delivered.session) })}
                  </>
                }
              />
            </span>
          </p>
        )}
        {count === 0 && (!delivered || over) && (
          <p className="text-[12px] text-slate-500">
            {over ? t("Drop to attach it") : t("Nothing attached. Drag files here; the other ways are in the Next prompt view.")}
          </p>
        )}
        {capabilities.attach === "clipboard" && pins.length > 0 && (
          <Tooltip content={<span>{t("Copy the files to paste into {tool}", { tool: shortName })}</span>}>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(filesText(pins))}
              className="flex items-center gap-1 self-start rounded-md border border-line px-2 py-0.5 text-[12px] text-slate-300 hover:bg-raised hover:text-slate-100"
            >
              <ClipboardCopy className="size-3.5" />
              {t("Copy")}
            </button>
          </Tooltip>
        )}
      </div>
      {/* Outside the scrolling part: with many attachments or a short window the list must not slip out of sight.
          The same area: the prepared prompts follow what is attached, set off by room only */}
      <div className={`flex flex-col px-3 pb-2.5 ${openPrompt ? "min-h-0 flex-1" : "shrink-0"}`}>
        <PreparedPrompts open={openPrompt} onOpen={onOpenPrompt} age={(ms) => since(ms, now)} />
      </div>
    </section>
  );
}
