import { AccountMark } from "./ProjectMark";
import { drawn } from "../perf";
import { SessionsFoot } from "./StatusBar";
import { HintsDone } from "./views/Way";
import { accountLook, useAccounts } from "../accounts";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  Globe,
  Monitor,
  GitCompareArrows,
  Eraser,
  Play,
  Layers,
  Loader,
  Radio,
  RotateCcw,
  Power,
  SquareTerminal,
  User, MessagesSquare } from "lucide-react";
import { HookPanel } from "./AssistantStatus";
import { Tooltip, ToolTipBody } from "./Tooltip";
import { isTerminalDoor, pendingSession, forgetSession, tidySessions, openSession, resumeSession, stopSession, renameSession, type AssistantState, type ProjectInfo, type Session } from "../backend";
import { ReviewButton } from "./ReviewPicker";
import { RoleChip, roleWorking } from "./RoleChip";
import { DialogueBadge, HandoverLine, ReviewOutcome } from "./ReviewOutcome";
import { FinishingLine } from "./views/conversation/Finishing";
import { RelayButton } from "./RelayButton";
import { handoversTo } from "../review";
import { useProjectAccount, useProjectLook } from "../projectLook";
import { usePending, type Pending } from "../pending";
import { StartCommand, useSessionCommands } from "./SessionCommands";
import { AlignedSigns, HoverTools, Tool, ToolGap } from "./RowTools";
import { useContextMenu } from "./ContextMenu";
import { projectHarness, shortId, useConnections, useSessionMarks, type SessionMark } from "../assistant";
import { GoBadge, SessionBadge, otherLine } from "./SessionBadge";
import { HeaderBar } from "./HeaderBar";
import { SidebarSummary } from "./SidebarSummary";
import type { GitView } from "../git";
import type { OpenProject } from "./ProjectHeader";
import { needsYou, OPENED_AT, putAside, useNow, useWaiting, waitKey, waitsSince } from "../attention";
import { showTurnOf } from "../turns";
import { showRequestOf, showSession, useShownSession } from "../talk";
import { sessionToShow } from "../talkModel";
import { plural } from "../git";
import { LOCALE } from "../i18n";
import { blockedUntil, resetAt } from "../usage";
import { t } from "../i18n";
import { since } from "../i18n";
import { givePrompt, PROMPT_DRAG, ReadyToStart, StartedPrompt } from "./PreparedPrompts";
import { usePreparedPrompts } from "../prompts";
import type { PreparedPrompt } from "../backend";
import { usePerProject } from "../projectMemory";
import { useReviewFacts } from "../windowFacts";
import { askHandOn } from "../handOn";
import { useSessionActions } from "./views/conversation/WholeSession";
import { CardAsk } from "./views/conversation/QuickAnswer";
import { DeckSign, RemoteSign } from "./NewSession";

interface Props {
  assistant: AssistantState;
  /** Shows a file the assistant wrote: selects it in the file list and the deck */
  onShowFile: (path: string) => void;
  project: ProjectInfo | null;
  onOpenProject: OpenProject;
  onToggleLog: () => void;
  git: GitView;
}

/**
 * The sessions column, in two areas: the sessions working in the project (those that wait for you
 * first, as their own group, coloured only while something does) and the prepared prompts. Below the header a
 * short summary of what file list and views show; it also feeds the project's row in the
 * overview of all projects (docs/UEBERSICHT.md).
 */
export const SessionsPanel = memo(function SessionsPanel(props: Props) {
  drawn("Sessions");
  // The prepared prompt open in its editor, kept per project
  const [openPrompt, setOpenPrompt] = usePerProject<string | null>("openPrompt", () => null);
  // Read once here: the cards below the sessions, and those that went to a session under "Earlier"
  const prepared = usePreparedPrompts();
  return (
    <aside data-tour="sessions" className={`zone-side grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)_auto_auto] border-r border-line bg-panel`}>
      <HeaderBar project={props.project} />
      <SidebarSummary git={props.git} assistant={props.assistant} project={props.project} />
      <Sessions state={props.assistant} onShowFile={props.onShowFile} started={(prepared.prompts ?? []).filter((p) => p.started)} onOpenPrompt={setOpenPrompt} onPromptsChanged={prepared.reload} />
      <Prompts openPrompt={openPrompt} onOpenPrompt={setOpenPrompt} prepared={prepared} project={props.project} assistant={props.assistant} />
      <SessionsFoot assistant={props.assistant} />
    </aside>
  );
});

const time = (ms: number) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

/** What a reviewer offers once it answered: its findings (planning and building went with D29). */
function Outcome({ session: s, onError }: { session: Session; onError: (e: unknown) => void }) {
  const { handovers } = useReviewFacts();
  const answered = handoversTo(s, handovers).find((h) => h.stage !== "given" && h.stage !== "pasting");
  return (answered && answered.kind !== "build" && answered.kind !== "return") || s.role === "reviewer" ? (
    <ReviewOutcome session={s} onError={onError} />
  ) : null;
}

/** A session's name; one without a title by its id, as its card shows it. */
export const titleOf = (s: Session) => s.title ?? t("Session {id}", { id: shortId(s.id) });
const markOf = (s: Session, known: SessionMark | null): SessionMark =>
  known ?? { id: s.id, color: `var(--color-session-${s.color})`, short: s.short, title: s.title };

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
  // The limit has started over since, or CodeDeck does not know when it does: there is work left to go on with
  if (s.turnDone != null && s.cutOff) return { words: t("cut off"), when: since(s.turnDone, now), at: s.turnDone, tone: "wait" };
  if (s.turnDone != null) return { words: t("finished"), when: since(s.turnDone, now), at: s.turnDone, tone: s.seen ? "quiet" : "done" };
  return { words: t("idle"), when: since(s.last, now), at: s.last, tone: "quiet" };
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

function Sessions({ state, onShowFile, started, onOpenPrompt, onPromptsChanged }: { state: AssistantState; onShowFile: (path: string) => void; started: PreparedPrompt[]; onOpenPrompt: (name: string) => void; onPromptsChanged: () => void }) {
  const look = useProjectLook(undefined);
  const mine = useProjectAccount(state, look);
  const hooks = useConnections();
  const harness = projectHarness(state);
  const marks = useSessionMarks();
  const now = useNow();
  // Not the ones you are busy with: ended, never reported (known from the log only), or idle for hours
  // Led from the deck it runs as long as its holder does, quiet or not: never under "Earlier"
  const isEarlier = (s: Session) =>
    s.doors[0] !== "deck" &&
    ((s.status === "ended" && needsYou(s) !== "done") || !s.capabilities.liveStatus || (s.status === "idle" && now - s.last > EARLIER_AFTER_MS));
  // One list in the order the sessions started: with one to three of them a card that changes its
  // place each time it asks or finishes costs more than it shows (user, 2026-11-20; replaces the
  // group "Needs you" of D27). What waits for you says so on its own card
  const earlier = state.sessions.filter((s) => isEarlier(s));
  // Folded until opened: earlier sessions are rarely what one is here for (user, 2026-12-03)
  const [showEarlier, setShowEarlier] = useState<boolean | null>(null);
  const earlierOpen = showEarlier ?? false;
  const Fold = earlierOpen ? ChevronDown : ChevronRight;
  // What the last tidying did, for a few seconds under the bar
  const [tidied, setTidied] = useState<string | null>(null);
  const tidiedLine = (
    <p className="px-3 pb-1.5 text-[11px] text-slate-400" role="status">
      {tidied}
    </p>
  );
  const allPending = usePending(look?.path, state.sessions);
  const pending = allPending;
  const waiting = useWaiting(state);
  const waits = new Map(waiting.map((s) => [s.id, needsYou(s) ?? undefined]));
  const asking = waiting.filter((s) => needsYou(s) === "asks").length;
  const item = (s: Session, earlier = false) => {
    const tool = state.harnesses.find((h) => h.id === s.harness) ?? harness;
    const wait = waits.get(s.id);
    return (
      <SessionItem
        key={wait ? waitKey(s) : s.id}
        session={s}
        wait={wait}
        earlier={earlier}
        now={now}
        blockedUntil={blockedUntil(state.usage, s.account, now)}
        onShowFile={onShowFile}
        toolName={tool.name}
        toolShort={tool.shortName}
        projectPath={look?.path}
        projectTool={mine.harness.id}
        starting={pending.some((p) => p.id === s.id)}
      />
    );
  };
  // Started in a folder outside the project (above it, the home folder, beside it): it may change code here,
  // but it is not one of the project's sessions. In a section of its own, folded at first (user, 2026-12-18:
  // they made the project's own hard to find). One of a project below stays: it works in this folder
  // The other way round, a session of a project in a subfolder of this one (an umbrella project) is that
  // project's: in a section of its own too (user, 2026-12-19). A plain subfolder (`src-tauri`) stays here
  const whereOf = (s: Session) => marks.of(s.id)?.elsewhere?.where ?? null;
  const outside = (s: Session) => whereOf(s) === "above" || whereOf(s) === "beside";
  const inside = (s: Session) => whereOf(s) === "below";
  const current = state.sessions.filter((s) => !isEarlier(s));
  useSessionKeys(current, waiting);
  const listed: ReactNode[] = current.filter((s) => !outside(s) && !inside(s)).map((s) => item(s));
  const others = current.filter(outside);
  const nested = current.filter(inside);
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
        {state.sessions.length > 0 || pending.length > 0 ? (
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
            {/* A pair (user, 2026-12-19): from folders outside the project, from projects inside it */}
            <FoldedSessions
              sessions={others}
              title={t("From folders outside")}
              hint={t("Sessions started in a folder outside this project, above or beside it: they may change code here")}
              item={item}
            />
            <FoldedSessions
              sessions={nested}
              title={t("From projects inside")}
              hint={t("Sessions of projects in a subfolder of this one: they belong to that project and may change code here")}
              item={item}
            />
            {earlier.length + started.length > 0 && (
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
                    <span className="font-normal tracking-normal normal-case">{earlier.length + started.length}</span>
                  </button>
                  <TidyEarlier sessions={earlier} onDone={setTidied} />
                </div>
                {tidied && tidiedLine}
                {/* The latest first: the one to continue is most often the one that ran last */}
                {/* Room above: the first card's tools stand on its top edge, not over "Tidy up" */}
                {earlierOpen && <ul className="flex flex-col gap-1.5 px-2 pt-1.5 pb-2">{[...earlier].sort((a, b) => b.last - a.last).map((s) => item(s, true))}</ul>}
                {/* Prompts that went to a session, as what; the way back to "Ready to start" (user, 2026-12-03) */}
                {earlierOpen && started.length > 0 && (
                  <AlignedSigns as="ul" className="flex flex-col px-2 pb-2">
                    {[...started].sort((a, b) => (b.started?.at ?? 0) - (a.started?.at ?? 0)).map((p) => (
                      <StartedPrompt key={p.name} prompt={p} as={startedAs(p, state.sessions)} age={since(p.started?.at ?? p.modified, now)} onOpen={() => onOpenPrompt(p.name)} onDone={onPromptsChanged} />
                    ))}
                  </AlignedSigns>
                )}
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
  // Without a terminal program the tmux command in the tooltip is the way in. Led from the deck there is
  // nothing to answer in its terminal: its conversation shows in the deck once it reports
  const deck = !!pending.deck;
  const terminal = pending.door && !deck;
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
          <span className={`${pending.role ? "" : "ml-auto"} flex shrink-0 items-center gap-1.5 rounded-full px-2 py-px text-[11px] font-medium ${pending.waits && !deck ? "text-changed" : PILL.quiet}`}>
            {pending.ready && !deck ? t("waits for your prompt") : pending.waits && !deck ? t("may be asking") : t("starting")}
          </span>
        </span>
        <span className="truncate text-[12px] text-slate-400">
          {deck
            ? t("Starts in the deck: its conversation opens in a moment.")
            : pending.ready
            ? t("Write your first prompt in its terminal: it reports only then.")
            : pending.waits
              ? t("Nothing reported yet: it may ask a question, e.g. whether to trust the folder.")
              : t("It reports in a moment")}
        </span>
        {/* As every session: where it runs, the tools on the right while the mouse is on it */}
        <span className="flex h-[22px] items-center gap-1.5 text-[11px] text-slate-500">
          {deck ? (
            <span title={t("Led from the deck: CodeDeck runs it in tmux ({name}), there is nothing to type there", { name: pending.name })} className="flex h-[18px] shrink-0 items-center gap-1 rounded border border-ai/50 px-1 leading-none text-ai">
              <MessagesSquare className="size-3 shrink-0" />
              {t("In the deck")}
            </span>
          ) : (
            <span title={t("Runs in tmux ({name}). Attach with: tmux attach -t {name}", { name: pending.name })} className="flex h-[18px] shrink-0 items-center rounded border border-line px-1 leading-none text-slate-300">
              tmux
            </span>
          )}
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

/**
 * Alt+↓/↑ shows the conversation of the next or previous session led from the deck, in the order of
 * the list, Alt+W of the next one that waits for you (docs/GESPRAECH.md 5.1); from anywhere in the window, the tab comes to the front.
 */
function useSessionKeys(list: Session[], waiting: Session[]) {
  const shown = useShownSession();
  const facts = useRef({ list, waiting, shown });
  facts.current = { list, waiting, shown };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
      const down = e.key === "ArrowDown";
      const up = e.key === "ArrowUp";
      const waits = e.code === "KeyW";
      if (!down && !up && !waits) return;
      // The prompt editor moves lines with Alt+↑/↓: it keeps them
      if (e.target instanceof Element && e.target.closest(".cm-editor")) return;
      // Only those with a conversation here: the others show nothing in the tab yet
      const list = facts.current.list.filter((s) => s.doors[0] === "deck");
      const { waiting, shown } = facts.current;
      // None chosen: the tab shows the latest led from the deck, so one starts from there
      const at = list.findIndex((s) => s.id === sessionToShow(list, shown)?.id);
      const candidates = waits ? list.filter((s) => waiting.some((w) => w.id === s.id) && s.id !== shown) : list;
      if (candidates.length === 0) return;
      e.preventDefault();
      let next: Session | undefined;
      if (waits) next = candidates.find((s) => list.indexOf(s) > at) ?? candidates[0];
      else next = list[at < 0 ? (down ? 0 : list.length - 1) : (at + (down ? 1 : -1) + list.length) % list.length];
      if (next) showSession(next.id, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function SessionItem({ session: s, wait, earlier = false, now, blockedUntil: reset, onShowFile, toolName, toolShort, projectPath, projectTool, starting }: { session: Session; wait?: "asks" | "done"; earlier?: boolean; now: number; blockedUntil: number | null; onShowFile: (path: string) => void; toolName: string; toolShort: string; projectPath: string | undefined; projectTool: string; starting: boolean }) {
  const { handovers } = useReviewFacts();
  const [open, setOpen] = useState(false);
  // Two lines until opened under "Earlier"
  const folded = earlier && !open;
  const [renaming, setRenaming] = useState(false);
  const marks = useSessionMarks();
  const mark = markOf(s, marks.of(s.id));
  const shownInDeck = useShownSession();
  const Chevron = open ? ChevronDown : ChevronRight;
  // Its account's limit is used up: its sign says so in red, whatever it does. Only one in the middle of a turn,
  // or whose turn the limit cut off, waits for the reset; a finished or asking one keeps its own state, or it would seem to have work left
  // (user, 2026-12-19)
  const usedUp = reset !== null && s.status !== "ended" ? t("The limit of its account is used up. It can go on from {time}.", { time: resetAt(reset, now, LOCALE) }) : null;
  const cutOff = s.status === "idle" && !!s.cutOff;
  const blocked = reset !== null && (s.status === "working" || cutOff);
  const status = blocked ? { words: t("waits for reset"), when: resetAt(reset, now, LOCALE), at: null, tone: "problem" as Tone } : statusWords(s, now);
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
  const door = s.doors[0] === undefined ? null : s.doors[0] === "desktop" ? "desktop" : s.doors[0] === "deck" ? "deck" : "terminal";
  const go = (to: "desktop" | "terminal" | "browser" | "auto") => {
    if (!projectPath || canResume || (to === "terminal" && !terminalDoor) || (to === "auto" && !door)) return;
    setFailed(null);
    // Led from the deck: its way in is the Conversation tab of this window
    if (to === "auto" && door === "deck") return s.status === "waiting" ? showRequestOf(s.id) : showSession(s.id, true);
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
  // A prepared prompt dropped here: its text to the clipboard, its terminal (or desktop app) opens to
  // paste it there; CodeDeck types nothing into a chat (user, 2026-12-03)
  const [dropOver, setDropOver] = useState(false);
  const [given, setGiven] = useState(false);
  // Its handover asked for (T124): where the request went, for a moment on the card
  const [handing, setHanding] = useState<"asked" | "copied" | null>(null);
  const handOn = () => {
    setFailed(null);
    askHandOn(s)
      .then((how) => {
        setHanding(how);
        setTimeout(() => setHanding(null), 10_000);
        if (how === "copied" && door && door !== "deck" && projectPath) void openSession(projectPath, s.id, terminalDoor ? "terminal" : "auto").catch(fail);
      })
      .catch(fail);
  };
  const takesPrompt = (e: React.DragEvent) => !!door && !canResume && s.status !== "ended" && !!projectPath && e.dataTransfer.types.includes(PROMPT_DRAG);
  const dropPrompt = (e: React.DragEvent) => {
    if (!takesPrompt(e)) return;
    e.preventDefault();
    setDropOver(false);
    const name = e.dataTransfer.getData(PROMPT_DRAG);
    setFailed(null);
    givePrompt(name, s.id, () => (door === "deck" ? Promise.resolve(showSession(s.id, true)) : openSession(projectPath!, s.id, terminalDoor ? "terminal" : "auto")))
      .then(() => {
        setGiven(true);
        setTimeout(() => setGiven(false), 8000);
      })
      .catch(fail);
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
  // The one menu of a session, the same as its ⋯ in the Conversation tab, with what only the card knows
  const actions = useSessionActions(s, projectPath ?? "", () => setRenaming(true), {
    handOn,
    startCommand: commands?.start ?? undefined,
    restart: canRestart ? () => void stopSession(projectPath!, s.id, true).catch(fail) : undefined,
    remove: { run: () => forgetSession(s.id), can: removable },
  });
  const openMenu = (e: React.MouseEvent) => menu.open(e, titleOf(s), actions.items);
  return (
    <li
      // On the list: what belongs to this session stands out in the file list
      onMouseEnter={() => marks.hover(s.id)}
      // The column is the list of the Conversation tab: a click chooses whose conversation it shows
      // (not while text is being selected on the card, nor with a click meant for one of its buttons)
      onClick={(e) => window.getSelection()?.isCollapsed !== false && !(e.target as Element).closest("button, a, input, textarea") && showSession(s.id)}
      aria-current={shownInDeck === s.id ? "true" : undefined}
      style={shownInDeck === s.id ? { ["--shown-color" as string]: mark.color } : undefined}
      onContextMenu={openMenu}
      onDragOver={(e) => {
        if (!takesPrompt(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropOver(false)}
      onDrop={dropPrompt}
      // `data-event`: a theme can make the reason stand out in its colour (docs/STYLING.md, `events`)
      data-event={wait === "asks" ? "waiting" : wait}
      className={`group/session @container/card relative rounded-md ${dropOver ? "ring-2 ring-ai ring-inset" : ""} ${shownInDeck === s.id ? "shown-session" : ""} ${
        wait
          ? `event-row wait-card bg-raised ${wait === "asks" ? "wait-card-asks" : ""} ${waitsSince(s) > OPENED_AT ? "attention-new" : ""}`
          : open
            ? "bg-raised/60"
            : "hover:bg-raised/40"
      } ${!wait && s.status === "working" && !earlier ? "working-card" : ""}`}
    >
      <div className="flex min-w-0 items-start gap-2.5 py-2 pr-2.5 pl-2.5 text-left">
        {/* The badge stands alone, large; a click goes to the session (desktop app, else terminal), a middle
            click to its terminal. An ended one is continued only by its button: a click must not start a process */}
        {canGo ? (
          <GoBadge
            mark={mark}
            large
            blocked={usedUp}
            title={door === "deck" ? t("Open its conversation in the deck") : terminalDoor ? t("Go to it ({door}) · middle click: terminal", { door: door === "desktop" ? t("desktop app") : t("terminal") }) : t("Open in the desktop app")}
            onGo={() => go("auto")}
            onTerminal={terminalDoor ? () => go("terminal") : undefined}
          />
        ) : (
          <span className={`mt-0.5 ${s.status === "ended" ? "opacity-60" : ""}`}>
            <SessionBadge mark={mark} large blocked={usedUp} />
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
            {s.role && <RoleChip role={s.role} className="ml-auto" />}
            <span
              title={cutOff ? t("The limit of its account cut its turn off: there is work left") : status.at !== null ? t("since {time}", { time: time(status.at) }) : undefined}
              // A finished turn you saw is no event any more: quiet, as the pill
              data-event={blocked || cutOff ? "blocked" : s.status === "idle" && s.turnDone != null && s.capabilities.liveStatus ? (s.seen ? "idle" : "done") : s.status}
              className={`event-chip ${s.role ? "" : "ml-auto"} flex shrink-0 items-center gap-1.5 rounded-full px-2 py-px text-[11px] font-medium whitespace-nowrap ${PILL[status.tone]} ${status.tone === "ai" ? "working-pill" : ""}`}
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
                style={mark.elsewhere.where !== "above" ? { background: mark.elsewhere.color } : { borderColor: mark.elsewhere.color }}
                className={`size-2 shrink-0 rounded-full ${mark.elsewhere.where === "above" ? "border-[1.5px]" : ""}`}
              />
              {otherLine(mark.elsewhere.name)}
            </span>
          )}
          {/* What counts now, in full width: the question and what it is about; the turn's last words; the step.
              Under "Earlier" a card is two lines until it is opened: ten old sessions must not fill the column */}
          {/* What it does for a handover, and where that stands (docs/ARBEITSMODI.md 5) */}
          {!folded && <HandoverLine session={s} />}
          {/* Being finished after its closing turn: how far, or where it stopped */}
          {!folded && projectPath && <FinishingLine session={s} root={projectPath} />}
          {/* Where its review stands is a state, not an action: up here, not among the buttons below
              (user, 2026-11-30: the foot grew too wide) */}
          {s.role !== "reviewer" && projectPath && !folded && (
            <span className="-ml-1 flex">
              <DialogueBadge session={s} words />
            </span>
          )}
          {folded ? null : s.status === "waiting" ? (
            door === "deck" ? (
              // Led from the deck: what it asks, answered right here when it is simple (T113)
              <span className="text-[12px]">
                <CardAsk session={s.id} fallback={s.message ?? t("Waits for your answer")} />
              </span>
            ) : (
              <span className="flex flex-col gap-1 text-[12px]">
                {/* Not amber as well: frame, pill and "Answer" call already (four times amber per card was too loud) */}
                <span className="line-clamp-2 text-slate-200">{s.message ?? t("Waits for your answer")}</span>
                {about && <code title={about} className="selectable line-clamp-2 rounded bg-base/70 px-1.5 py-0.5 font-mono text-[11px] break-all text-slate-200">{about}</code>}
              </span>
            )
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
              <HintsDone session={s.id} />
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
            {s.turnDone != null && (s.status === "idle" || s.role === "reviewer") && projectPath && <Outcome session={s} onError={fail} />}
            {/* The relay: its account runs out, or it may give the work back (docs/ARBEITSMODI.md 4) */}
            {projectPath && (
              <RelayButton session={s} onError={fail} />
            )}
            {/* Where its review dialogue stands, if anyone reviewed its work */}
            {/* A reviewer's own turn is reviewed by nobody: its findings go back instead */}
            {/* At every finished turn, not only one CodeDeck saw files in: a turn may write with the shell alone */}
            {s.status === "idle" && s.turnDone != null && projectPath && s.role !== "reviewer" && s.role !== "planner" && <ReviewButton source={{ kind: "session", session: s }} onError={fail} />}
            <span className="flex-1" />
            {/* On the card's top edge, a small toolbar over its frame: in the row of buttons it was cut
                off or covered "Turn" and "Second opinion" (test run 4; user, 2026-12-04). High enough to
                leave the state below it in sight (T60). Placed by
                the card (positioned), so the row's overflow does not clip it */}
            <span className="absolute -top-3.5 right-2 z-20 flex shadow-md">
            <HoverTools show="group-hover/session:flex group-has-[:focus-visible]/session:flex" open={!!menu.element}>
              {s.doors.length > 0 && (
                <>
                  {s.doors.includes("desktop") && <Tool icon={Monitor} label={t("Open in the desktop app")} hint={door === "desktop" ? t("Also: click its sign") : undefined} onClick={() => go("desktop")} />}
                  {s.doors.includes("browser") && <Tool icon={Globe} label={t("Open in the browser (Remote Control)")} onClick={() => go("browser")} />}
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
              {(s.doors.length > 0 || canRestart || canStop || wait === "done") && <ToolGap />}
              <Tool icon={Ellipsis} label={t("More (also right click)")} onClick={(e) => openMenu(e)} />
            </HoverTools>
            </span>
            {canResume ? (
              <button
                type="button"
                disabled={resuming}
                onClick={(e) => (e.stopPropagation(), resume())}
                onDoubleClick={(e) => e.stopPropagation()}
                // Once started, a click shows its terminal (the backend starts no second process): the
                // tool may wait for an answer there before it reports
                title={starting ? t("Already being continued in tmux: opens its terminal") : s.actions.includes("toTerminal") ? t("Continue this conversation in the deck, where it ran last · elsewhere: its menu") : t("Continue this conversation in a new process, in tmux · elsewhere: its menu")}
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
              // Going in is a double click or this button; the tools on hover sit on the card's top edge
              // now, so the button stays in sight while the mouse is on the card (user, 2026-12-04).
              // While it asks, "Answer" is the filled button: it is what the card waits for
              s.status === "waiting" ? (
                <button
                  type="button"
                  onClick={(e) => (e.stopPropagation(), go("auto"))}
                  onDoubleClick={(e) => e.stopPropagation()}
                  title={door === "deck" ? t("Open its conversation in the deck") : door === "desktop" ? t("Open in the desktop app") : background ? t("Open it in a terminal; it keeps running in the background") : t("Open in a terminal")}
                  className="flex h-[20px] shrink-0 items-center gap-0.5 rounded bg-changed px-1.5 leading-none font-medium text-[var(--sx-on-warn,var(--color-base))] hover:brightness-110"
                >
                  {t("Answer")}
                  <ArrowUpRight className="size-3 shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => go("auto")}
                  title={door === "deck" ? t("Open its conversation in the deck") : door === "desktop" ? t("Open in the desktop app") : t("Open in a terminal")}
                  // Where it runs, named on every card as a chip (user, 2026-12-17: deck, desktop or terminal
                  // must be told apart at a glance); the deck in the colour of what CodeDeck leads itself
                  // Filled, so that it reads as a button beside the quiet place word before the account (user, 2026-12-18)
                  className={`flex h-[20px] shrink-0 items-center gap-1 rounded border px-1.5 leading-none font-medium shadow-sm ${door === "deck" ? "border-ai/50 bg-ai/15 text-ai hover:bg-ai/25" : "border-line bg-raised text-slate-200 hover:bg-overlay-hover hover:text-slate-50"}`}
                >
                  {door === "deck" ? <MessagesSquare className="size-3 shrink-0" /> : door === "desktop" ? <Monitor className="size-3 shrink-0" /> : <SquareTerminal className="size-3 shrink-0" />}
                  {/* A second opinion as a report has nobody at its terminal: one only reads along there */}
                  <span className="hidden @[13rem]/card:inline">{door === "deck" ? t("Conversation") : door === "desktop" ? t("Desktop") : s.status !== "ended" && handoversTo(s, handovers).some((h) => h.report) ? t("Read along") : t("Terminal")}</span>
                </button>
              )
            )}
          </span>
        </span>
      </div>
      {failed && <p className="selectable px-3 pb-1.5 pl-[54px] text-[11px] text-problem">{failed}</p>}
      {handing && (
        <p role="status" className="px-3 pb-1.5 pl-[54px] text-[11px] text-ai">
          {handing === "asked"
            ? t("Asked for its handover: the prompt appears under Ready to start.")
            : t("The request for a handover is in the clipboard: paste it into the session. Its prompt then appears under Ready to start.")}
        </p>
      )}
      {given && (
        <p role="status" className="px-3 pb-1.5 pl-[54px] text-[11px] text-ai">
          {door === "deck" ? t("The prompt is in the clipboard: paste it into the field of the Conversation tab.") : door === "desktop" ? t("The prompt is in the clipboard: paste it into the chat of the desktop app.") : t("The prompt is in the clipboard: paste it into its terminal.")}
        </p>
      )}
      {menu.element}
      {actions.failed && <p className="selectable px-3 pb-1.5 pl-[54px] text-[11px] text-problem">{actions.failed}</p>}
      {actions.dialog}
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
 *  title; the mouse on it shows what is that session's in the file list. */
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
      {/* Only a sign (user, 2026-12-05): the way in from this computer is the session's own sign; the
          remote address is for another device, where one has it from the tool itself */}
      {place.remote && (
        <span title={t("Remote control is on: reachable from another device or the browser right now")} aria-label={t("reachable from anywhere")} className="flex shrink-0 text-ai">
          <Radio className="size-3.5" />
        </span>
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
/** Where a session lives (user, 2026-12-18): led from the deck, remote (started by CodeDeck in tmux), or
 *  outside (started by hand, CodeDeck only hears it). An ended one: where it ran last, if it can go on. */
type Whereabouts = "deck" | "remote" | "outside";
function whereaboutsOf(s: Session): Whereabouts | null {
  if (s.status === "ended") return s.actions.includes("toTerminal") ? "deck" : s.actions.includes("toDeck") ? "remote" : null;
  if (s.doors.includes("deck")) return "deck";
  // In the background it has a chip of its own
  if (!s.place || s.place.background) return null;
  return s.place.launched ? "remote" : "outside";
}

/** The place, as a quiet word before the account: a fact, not a button (the ways in are the buttons). */
function Whereabouts({ place }: { place: Whereabouts }) {
  const Sign = place === "deck" ? DeckSign : place === "remote" ? RemoteSign : null;
  const title =
    place === "deck"
      ? t("Led from the deck: you write in the Conversation tab")
      : place === "remote"
        ? t("Started by CodeDeck in tmux: reachable from its terminal, the desktop app and the browser")
        : t("Started outside CodeDeck: CodeDeck only hears it")
  return (
    <span title={title} className="flex shrink-0 cursor-default items-center gap-1 text-slate-500">
      {Sign && <Sign className={`size-3 shrink-0 ${place === "deck" ? "text-ai" : ""}`} />}
      <span className="hidden @[15rem]/card:inline">{place === "deck" ? t("Deck") : place === "remote" ? t("Remote") : t("Outside")}</span>
      <span className="text-slate-600">·</span>
    </span>
  );
}

function Who({ session: s, toolShort }: { session: Session; toolShort: string }) {
  const accounts = useAccounts();
  const look = s.account ? accountLook(accounts, s.account) : null;
  const place = whereaboutsOf(s);
  if (!look && !s.model && !place) return null;
  const name = look?.name ?? toolShort;
  return (
    // Too narrow for both, the account's name gives way first: the mark still tells the account
    <span title={[s.account ? `${name} (${s.account})` : name, s.model].filter(Boolean).join(" · ")} className="flex min-w-0 items-center gap-1 text-[11px] text-slate-400">
      {place && <Whereabouts place={place} />}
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
export function TitleField({ session: s, onDone }: { session: Session; onDone: () => void }) {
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

/* ── Prepared prompts ─────────────────────────────────────────────────────── */

/**
 * Prepared prompts, at the bottom of the column. What goes with a prompt is a reference the user
 * pastes into the chat (D29).
 */
function Prompts({ openPrompt, onOpenPrompt, prepared, project, assistant }: { openPrompt: string | null; onOpenPrompt: (name: string | null) => void; prepared: ReturnType<typeof usePreparedPrompts>; project: ProjectInfo | null; assistant: AssistantState }) {
  const now = useNow();
  // While a session asks, the cards fold into one line: who asks comes first
  const asking = useWaiting(assistant).some((s) => needsYou(s) === "asks");
  return (
    <section data-tour="prompts" className="flex min-h-0 flex-col">
      {/* As high as what it holds, the editor at a fixed height (user, 2026-12-03); many cards scroll, so the
          sessions above always keep room */}
      <div className="flex max-h-[50vh] shrink-0 flex-col overflow-y-auto px-2 pt-2 pb-2.5">
        <ReadyToStart
          prompts={prepared.prompts}
          error={prepared.error}
          reload={prepared.reload}
          open={openPrompt}
          onOpen={onOpenPrompt}
          age={(ms: number) => since(ms, now)}
          project={project}
          assistant={assistant}
          asking={asking}
        />
      </div>
    </section>
  );
}

/** As what a prompt went to a session: the session's title, else where it started. */
function startedAs(p: PreparedPrompt, sessions: Session[]): string {
  const s = p.started;
  const to = s && sessions.find((x) => x.id === s.session || (!!s.tmux && x.place?.tmux?.session === s.tmux));
  if (to) return t("started as {title}", { title: titleOf(to) });
  if (s?.session) return t("given to a session");
  return s?.tmux ? t("started in tmux {name}", { name: s.tmux }) : "";
}

/** Sessions that are not the project's own, in a section folded at first: what counts is said in its
 *  header, also while folded (a question is not missed, work here is named). */
function FoldedSessions({ sessions, title, hint, item }: { sessions: Session[]; title: string; hint: string; item: (s: Session) => ReactNode }) {
  const [open, setOpen] = useState(false);
  if (sessions.length === 0) return null;
  const Fold = open ? ChevronDown : ChevronRight;
  const ask = sessions.filter((s) => s.status === "waiting").length;
  // Files it wrote here are project-relative; elsewhere absolute
  const write = sessions.filter((s) => s.touched.some((f) => !f.path.startsWith("/"))).length;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={hint}
        className="flex w-full min-w-0 items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-semibold tracking-wider text-slate-500 uppercase hover:text-slate-300"
      >
        <Fold className="size-3.5 shrink-0" />
        <span className="truncate">{title}</span>
        <span className="font-normal tracking-normal normal-case">{sessions.length}</span>
        {ask > 0 && <span className="shrink-0 rounded-full bg-changed/20 px-1.5 font-medium tracking-normal text-changed normal-case">{plural(ask, "asks", "ask")}</span>}
        {write > 0 && <span className="shrink-0 rounded-full bg-ai/15 px-1.5 font-medium tracking-normal text-ai normal-case">{plural(write, "writes here", "write here")}</span>}
      </button>
      {open && <ul className="flex flex-col gap-1.5 px-2 pt-1.5 pb-2">{sessions.map((s) => item(s))}</ul>}
    </>
  );
}
