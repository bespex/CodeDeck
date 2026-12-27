import { AccountMark } from "./ProjectMark";
import { drawn } from "../perf";
import { SessionsFoot } from "./StatusBar";
import { HintsDone } from "./views/Way";
import { accountLook, useAccounts } from "../accounts";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleOff,
  Copy,
  Ellipsis,
  Globe,
  Monitor,
  GitCompareArrows,
  Eraser,
  Play,
  Layers,
  Loader,
  Moon,
  Radio,
  RotateCcw,
  Power,
  SquareTerminal,
  User,
  MessagesSquare,
} from "lucide-react";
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
import { awaitSessionStart, cancelAwaitedStart, matchAwaitedSession, showRequestOf, showSession, useShownSession } from "../talk";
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
import { DeckSign, RemoteSign } from "./NewSession";
import { useSessionActions } from "./views/conversation/WholeSession";
import { CardAsk } from "./views/conversation/QuickAnswer";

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

/* ── Needs you ─────────────────────────────────────────────────────────────── */

/** A session that reports but has been idle this long is no longer one you are busy with. To become a setting. */
const EARLIER_AFTER_MS = 6 * 3600_000;

/* ── Sessions ──────────────────────────────────────────────────────────────── */

type StatusIconKind = "working" | "asks" | "done" | "doneSeen" | "idle" | "ended" | "blocked" | "cutOff";

/** Distinguishes session states by an icon behind the calm status word, coloured only where it counts. */
function StatusIcon({ kind }: { kind: StatusIconKind }) {
  switch (kind) {
    case "working":
      return <Loader className="size-3.5 shrink-0 animate-spin text-ai" />;
    case "asks":
      return <CircleHelp className="size-3.5 shrink-0 text-changed" />;
    case "done":
      return <CircleCheck className="size-3.5 shrink-0 text-added" />;
    case "doneSeen":
      return <CircleCheck className="size-3.5 shrink-0 text-added/70" />;
    case "blocked":
      return <CircleAlert className="size-3.5 shrink-0 text-problem" />;
    case "cutOff":
      return <CircleAlert className="size-3.5 shrink-0 text-changed" />;
    case "ended":
      return <CircleOff className="size-3.5 shrink-0 text-slate-500" />;
    case "idle":
      return <Moon className="size-3.5 shrink-0 text-slate-500" />;
  }
}

/**
 * The state in a word or two, with the time that matters and its icon kind: how long it has been asking,
 * when its turn ended, when it was last active. While it works there is no timestamp.
 */
function statusWords(s: Session, now: number): { words: string; when: string | null; at: number | null; kind: StatusIconKind } {
  if (s.status === "working") return { words: t("working"), when: null, at: null, kind: "working" };
  if (s.status === "waiting") {
    const minutes = Math.floor((now - s.last) / 60_000);
    return { words: t("asks"), when: minutes < 1 ? t("just now") : t("for {n} min", { n: minutes }), at: s.last, kind: "asks" };
  }
  if (s.status === "ended") return { words: t("ended"), when: since(s.last, now), at: s.last, kind: "ended" };
  // Nothing was heard from it: whether it works right now is not known
  if (!s.capabilities.liveStatus) return { words: t("from its log"), when: since(s.last, now), at: s.last, kind: "idle" };
  // The limit has started over since, or CodeDeck does not know when it does: there is work left to go on with
  if (s.turnDone != null && s.cutOff) return { words: t("cut off"), when: since(s.turnDone, now), at: s.turnDone, kind: "cutOff" };
  if (s.turnDone != null) return { words: t("finished"), when: since(s.turnDone, now), at: s.turnDone, kind: s.seen ? "doneSeen" : "done" };
  return { words: t("idle"), when: since(s.last, now), at: s.last, kind: "idle" };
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
  // Those of a project in a subfolder stay out of it, in their own section with the running ones: among
  // the project's own they looked like its sessions (user, 2026-12-22)
  const whereOf = (s: Session) => marks.of(s.id)?.elsewhere?.where ?? null;
  const inside = (s: Session) => whereOf(s) === "below";
  const allEarlier = state.sessions.filter((s) => isEarlier(s));
  const earlier = allEarlier.filter((s) => !inside(s));
  const nestedEarlier = allEarlier.filter(inside);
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
        blockedUntil={blockedUntil(state.usage, s.account, now, s.model)}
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
  const outside = (s: Session) => whereOf(s) === "above" || whereOf(s) === "beside";
  const current = state.sessions.filter((s) => !isEarlier(s));
  useSessionKeys(current, waiting);
  // Once a freshly started or resumed session reports, select it (and for deck sessions, open Conversation
  // and focus its composer) and bring its card into view.
  useEffect(() => {
    const matched = matchAwaitedSession(state.sessions);
    if (!matched) return;
    requestAnimationFrame(() => {
      document.querySelector(`[data-session-id="${CSS.escape(matched)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }, [state.sessions]);
  const listed: ReactNode[] = current.filter((s) => !outside(s) && !inside(s)).map((s) => item(s));
  const others = current.filter(outside);
  const nested = current.filter(inside);
  return (
    // No tint of its own (user, 2026-11-17); a theme with zones colours the column
    <section className="flex min-h-0 flex-col border-b border-line">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* No count: the cards right below say who asks, the project bar says it from afar (user, 2026-12-24) */}
        <h2 className="flex h-9 items-center px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{t("Sessions")}</h2>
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
              earlier={nestedEarlier}
              title={t("From projects inside")}
              hint={t("Sessions of projects in a subfolder of this one: they belong to that project and may change code here")}
              item={item}
              onTidied={setTidied}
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
            {tidied && earlier.length + started.length === 0 && tidiedLine}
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
    <li className="group/pending session-card rounded-lg border border-line/80">
      <div className="session-card-head flex min-w-0 items-center gap-2 rounded-t-[7px] border-b border-line/80 px-2.5 py-1.5">
        {/* Its sign opens its terminal, as a session's sign goes to it (user, 2026-11-30) */}
        <button
          type="button"
          disabled={!terminal}
          onClick={() => void act(false)}
          title={terminal ? t("Open it in a terminal, answer, and leave with Ctrl+B, D") : undefined}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded border border-dashed border-slate-500/60 text-slate-400 enabled:hover:bg-overlay-hover enabled:hover:text-slate-100"
        >
          <Loader className="size-3 animate-spin [animation-duration:2.5s]" />
        </button>
        {/* Started for a handover: what for, from the first second (docs/ARBEITSMODI.md 5) */}
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-slate-100">{pending.subject ?? (pending.ready ? t("Ready") : t("Starting…"))}</span>
        {terminal && (
          <button
            type="button"
            onClick={() => void act(false)}
            title={t("Open it in a terminal, answer, and leave with Ctrl+B, D")}
            className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold text-ai hover:bg-ai/15"
          >
            <SquareTerminal className="size-3.5 shrink-0" />
            <span>{t("Terminal")}</span>
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1 px-2.5 py-2">
        <span className="truncate text-[12px] text-slate-400">
          {deck
            ? t("Starts in the deck: its conversation opens in a moment.")
            : pending.ready
              ? t("Write your first prompt in its terminal: it reports only then.")
              : pending.waits
                ? t("Nothing reported yet: it may ask a question, e.g. whether to trust the folder.")
                : t("It reports in a moment")}
        </span>
        {failed && <span className="selectable text-[11px] text-problem">{failed}</span>}
      </div>
      <div className="flex min-w-0 items-center gap-2 border-t border-line px-2.5 py-1.5 text-[11px] text-slate-500">
        {deck ? (
          <span title={t("Led from the deck: CodeDeck runs it in tmux ({name}), there is nothing to type there", { name: pending.name })} className="flex shrink-0 items-center gap-1 text-ai">
            <MessagesSquare className="size-3 shrink-0" />
            {t("In the deck")}
          </span>
        ) : (
          <span title={t("Runs in tmux ({name}). Attach with: tmux attach -t {name}", { name: pending.name })} className="shrink-0 text-slate-400">
            tmux
          </span>
        )}
        {pending.role && <RoleChip role={pending.role} />}
        <span className="flex-1" />
        <HoverTools show="group-hover/pending:flex">
          {terminal && <Tool icon={SquareTerminal} label={t("Open it in a terminal, answer, and leave with Ctrl+B, D")} hint={t("Also: click its sign")} onClick={() => void act(false)} />}
          {commands?.start && <Tool icon={Copy} label={t("Copy how it was started")} says={commands.tool ?? commands.start} onClick={() => void navigator.clipboard.writeText(commands.start!)} />}
          <ToolGap />
          <Tool icon={Power} danger label={t("End this AI session (it has not reported yet)")} says={commands?.stop} onClick={() => void act(true)} />
        </HoverTools>
        <span className={`flex shrink-0 items-center gap-1 font-medium ${pending.waits && !deck ? "text-slate-100" : "text-slate-400"}`}>
          <span>{pending.ready && !deck ? t("waits for your prompt") : pending.waits && !deck ? t("may be asking") : t("starting")}</span>
          {pending.waits && !deck ? <CircleHelp className="size-3.5 shrink-0 text-changed" /> : <Loader className="size-3.5 shrink-0 animate-spin text-ai" />}
        </span>
      </div>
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
  const status = blocked ? { words: t("waits for reset"), when: resetAt(reset, now, LOCALE), at: null, kind: "blocked" as StatusIconKind } : statusWords(s, now);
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
    awaitSessionStart(s.actions.includes("toTerminal") ? "deck" : "remote", [], s.id);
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
  const DoorIcon = door === "deck" ? MessagesSquare : door === "desktop" ? Monitor : SquareTerminal;
  const doorLabel =
    door === "deck"
      ? t("Conversation")
      : door === "desktop"
        ? t("Desktop")
        : s.status !== "ended" && handoversTo(s, handovers).some((h) => h.report)
          ? t("Read along")
          : t("Terminal");
  const statusTextTone =
    status.kind === "asks" || status.kind === "blocked" || status.kind === "cutOff"
      ? "font-medium text-slate-100"
      : status.kind === "working" || status.kind === "done"
        ? "font-medium text-slate-200"
        : status.kind === "ended"
          ? "text-slate-500"
          : "text-slate-400";
  return (
    <li
      data-session-id={s.id}
      // On the list: what belongs to this session stands out in the file list
      onMouseEnter={() => marks.hover(s.id)}
      // The column is the list of the Conversation tab: a click chooses whose conversation it shows
      // (not while text is being selected on the card, nor with a click meant for one of its buttons)
      onClick={(e) => {
        if (window.getSelection()?.isCollapsed === false || (e.target as Element).closest("button, a, input, textarea")) return;
        cancelAwaitedStart();
        showSession(s.id);
      }}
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
      className={`group/session @container/card session-card relative rounded-lg border text-left transition-colors ${dropOver ? "ring-2 ring-ai ring-inset" : ""} ${shownInDeck === s.id ? "shown-session" : ""} ${
        wait === "asks"
          ? `event-row border-changed/55 ${waitsSince(s) > OPENED_AT ? "attention-new" : ""}`
          : wait === "done"
            ? `event-row border-slate-300/35 ${waitsSince(s) > OPENED_AT ? "attention-new" : ""}`
            : open
              ? "border-slate-500/70"
              : "border-line/85 hover:border-slate-600"
      }`}
    >
      {/* Floating hover tools on the card's top edge */}
      <span className="absolute -top-3 right-2 z-20 flex shadow-md">
        <HoverTools show="group-hover/session:flex group-has-[:focus-visible]/session:flex" open={!!menu.element}>
          {s.doors.length > 0 && (
            <>
              {s.doors.includes("desktop") && <Tool icon={Monitor} label={t("Open in the desktop app")} hint={door === "desktop" ? t("Also: click its sign") : undefined} onClick={() => go("desktop")} />}
              {s.doors.includes("browser") && <Tool icon={Globe} label={t("Open in the browser (Remote Control)")} onClick={() => go("browser")} />}
              {terminalDoor && <Tool icon={SquareTerminal} label={t("Open in a terminal")} hint={t("Also: middle-click its sign")} onClick={() => go("terminal")} />}
            </>
          )}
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
          {(s.doors.length > 0 || canRestart || canStop || wait === "done") && <ToolGap />}
          <Tool icon={Ellipsis} label={t("More (also right click)")} onClick={(e) => openMenu(e)} />
        </HoverTools>
      </span>

      {/* 1. Distinct title bar: compact badge + name + fold chevron on the left, prominent Open link on the right */}
      <div className="session-card-head flex min-w-0 items-center gap-1.5 rounded-t-[7px] border-b border-line/80 px-2.5 py-1.5">
        {canGo ? (
          <GoBadge
            mark={mark}
            medium
            blocked={usedUp}
            title={door === "deck" ? t("Open its conversation in the deck") : terminalDoor ? t("Go to it ({door}) · middle click: terminal", { door: door === "desktop" ? t("desktop app") : t("terminal") }) : t("Open in the desktop app")}
            onGo={() => go("auto")}
            onTerminal={terminalDoor ? () => go("terminal") : undefined}
          />
        ) : (
          <span className={s.status === "ended" ? "opacity-60" : ""}>
            <SessionBadge mark={mark} medium blocked={usedUp} />
          </span>
        )}
        {renaming ? (
          <TitleField session={s} onDone={() => setRenaming(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setRenaming(true)}
            title={t("Rename")}
            className={`action-text min-w-0 truncate text-left text-[12.5px] font-semibold ${s.status === "ended" ? "font-medium text-slate-300" : "text-slate-100"}`}
          >
            {titleOf(s)}
          </button>
        )}
        {/* Folded, the line below that names its project is not there */}
        {folded && mark.elsewhere && (
          <span title={otherLine(mark.elsewhere.name)} className="flex max-w-[40%] shrink-0 items-center gap-1 text-[11px] text-slate-400">
            <span aria-hidden style={{ background: mark.elsewhere.color }} className="size-2 shrink-0 rounded-full" />
            <span className="truncate">{mark.elsewhere.name}</span>
          </span>
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          title={open ? t("Fold in") : t("Fold out: plan, files, context and controls")}
          className="-ml-1 shrink-0 rounded p-0.5 text-slate-500 hover:bg-overlay-hover hover:text-slate-200"
        >
          <Chevron className="size-3.5" />
        </button>
        <span className="min-w-1 flex-1" />
        {canResume ? (
          <button
            type="button"
            disabled={resuming}
            onClick={(e) => (e.stopPropagation(), resume())}
            onDoubleClick={(e) => e.stopPropagation()}
            title={starting ? t("Already being continued in tmux: opens its terminal") : s.actions.includes("toTerminal") ? t("Continue this conversation in the deck, where it ran last · elsewhere: its menu") : t("Continue this conversation in a new process, in tmux · elsewhere: its menu")}
            className="-mr-1 flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-slate-300 hover:bg-overlay-hover hover:text-slate-50 disabled:opacity-60"
          >
            {resuming || starting ? <Loader className="size-3.5 shrink-0 animate-spin" /> : <Play className="size-3 shrink-0" />}
            <span>{starting ? t("Starting…") : t("Continue")}</span>
          </button>
        ) : s.noContinue ? (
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
          s.noDoor === "noTerminal" ? (
            <span title={t("No terminal program was found on this computer (see About CodeDeck)")} className="shrink-0 text-[11px] text-slate-500">
              {t("no terminal found")}
            </span>
          ) : (
            <span title={t("CodeDeck cannot bring this AI session's window to the front on this computer: switch to it where it runs")} className="shrink-0 text-[11px] text-slate-500">
              {t("in its own terminal")}
            </span>
          )
        ) : s.status === "waiting" ? (
          <button
            type="button"
            onClick={(e) => (e.stopPropagation(), go("auto"))}
            onDoubleClick={(e) => e.stopPropagation()}
            title={door === "deck" ? t("Open its conversation in the deck") : door === "desktop" ? t("Open in the desktop app") : background ? t("Open it in a terminal; it keeps running in the background") : t("Open in a terminal")}
            className="-mr-1 flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold text-changed hover:bg-changed/15"
          >
            <DoorIcon className="size-3.5 shrink-0" />
            <span>{t("Answer")}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => (e.stopPropagation(), go("auto"))}
            onDoubleClick={(e) => e.stopPropagation()}
            title={door === "deck" ? t("Open its conversation in the deck") : door === "desktop" ? t("Open in the desktop app") : t("Open in a terminal")}
            className="-mr-1 flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold text-ai hover:bg-ai/15"
          >
            <DoorIcon className="size-3.5 shrink-0" />
            <span className="hidden @[13rem]/card:inline">{doorLabel}</span>
          </button>
        )}
      </div>

      {/* 2. Body: last request / current state and follow-up actions (omitted when folded under "Earlier") */}
      {!folded && (
        <div className="selectable flex cursor-text flex-col gap-1.5 px-2.5 py-2">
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
          <HandoverLine session={s} />
          {projectPath && <FinishingLine session={s} root={projectPath} />}
          {s.role !== "reviewer" && projectPath && (
            <span className="-ml-1 flex empty:hidden">
              <DialogueBadge session={s} words />
            </span>
          )}
          {s.status === "waiting" ? (
            door === "deck" ? (
              <span className="text-[12px]">
                <CardAsk session={s.id} fallback={s.message ?? t("Waits for your answer")} />
              </span>
            ) : (
              <span className="flex flex-col gap-1 text-[12px]">
                <span className="line-clamp-2 text-slate-200">{s.message ?? t("Waits for your answer")}</span>
                {about && <code title={about} className="selectable line-clamp-2 rounded bg-base/70 px-1.5 py-0.5 font-mono text-[11px] break-all text-slate-200">{about}</code>}
              </span>
            )
          ) : report ? (
            <span title={report} className={`line-clamp-3 text-[12px] ${wait ? "text-slate-200" : "text-slate-400"}`}>
              {report}
            </span>
          ) : head.from === "step" ? (
            <code title={head.text} className="truncate rounded bg-base/65 px-1.5 py-0.5 font-mono text-[11.5px] text-slate-200">
              {head.text}
            </code>
          ) : (
            <span title={head.text} className={`line-clamp-2 text-[12px] text-slate-400 ${head.from === "prompt" ? "italic" : ""}`}>
              {head.text}
            </span>
          )}
          {s.movedTo && <Related id={s.movedTo} words={t("Goes on in the background as")} />}
          {s.continues && <Related id={s.continues} words={t("Continues")} />}

          {/* Follow-up actions directly above the status bar: AI actions (AI colour) first, then the rest */}
          <div className="-mx-1 flex flex-wrap items-center gap-1 empty:hidden">
            {background && (
              <span
                title={t("Runs in the background, without a terminal. “Terminal” opens it there; it keeps running when you leave.")}
                className="flex h-[20px] shrink-0 items-center gap-1 rounded px-1.5 text-[11px] text-slate-300"
              >
                <Layers className="size-3.5 shrink-0 text-ai" />
                <span className="hidden @[20rem]/card:inline">{t("in the background")}</span>
              </span>
            )}
            {s.status === "idle" && s.turnDone != null && projectPath && s.role !== "reviewer" && s.role !== "planner" && <ReviewButton source={{ kind: "session", session: s }} onError={fail} />}
            {projectPath && <RelayButton session={s} onError={fail} />}
            {finished && (
              <button
                type="button"
                onClick={(e) => (e.stopPropagation(), showTurnOf(s.id))}
                onDoubleClick={(e) => e.stopPropagation()}
                title={t("Show what this turn changed, under Changes")}
                className="flex h-[20px] shrink-0 items-center gap-1 rounded px-1.5 text-[11.5px] font-medium text-slate-300 hover:bg-raised hover:text-slate-50"
              >
                <GitCompareArrows className="size-3.5 shrink-0 text-brand-soft" />
                <span>{t("Turn")}</span>
              </button>
            )}
            {s.turnDone != null && (s.status === "idle" || s.role === "reviewer") && projectPath && <Outcome session={s} onError={fail} />}
          </div>
        </div>
      )}

      {/* 3. Status bar at the foot: same background as the card body, clearly separated by a line */}
      <div className={`flex min-w-0 items-center gap-2 px-2.5 py-1.5 text-[11px] ${folded ? "" : "border-t border-line"}`}>
        {!folded && actions.move && <Whereabouts deck={!actions.move.toDeck} outside={s.noMove === "outside"} open={!!menu.element} onOpen={(e) => menu.open(e, "", [actions.move!.item])} />}
        <Who session={s} toolShort={toolShort} />
        <span className="flex-1" />
        {s.role && <RoleChip role={s.role} />}
        <HintsDone session={s.id} />
        {when}
        <span
          title={cutOff ? t("The limit of its account cut its turn off: there is work left") : status.at !== null ? t("since {time}", { time: time(status.at) }) : undefined}
          data-event={blocked || cutOff ? "blocked" : s.status === "idle" && s.turnDone != null && s.capabilities.liveStatus ? (s.seen ? "idle" : "done") : s.status}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap ${statusTextTone}`}
        >
          <span>{s.status === "working" && s.role ? roleWorking(s.role) : status.words}</span>
          <StatusIcon kind={status.kind} />
        </span>
      </div>

      {failed && <p className="selectable px-2.5 pb-1.5 text-[11px] text-problem">{failed}</p>}
      {handing && (
        <p role="status" className="px-2.5 pb-1.5 text-[11px] text-ai">
          {handing === "asked"
            ? t("Asked for its handover: the prompt appears under Ready to start.")
            : t("The request for a handover is in the clipboard: paste it into the session. Its prompt then appears under Ready to start.")}
        </p>
      )}
      {given && (
        <p role="status" className="px-2.5 pb-1.5 text-[11px] text-ai">
          {door === "deck" ? t("The prompt is in the clipboard: paste it into the field of the Conversation tab.") : door === "desktop" ? t("The prompt is in the clipboard: paste it into the chat of the desktop app.") : t("The prompt is in the clipboard: paste it into its terminal.")}
        </p>
      )}
      {menu.element}
      {actions.failed && <p className="selectable px-2.5 pb-1.5 text-[11px] text-problem">{actions.failed}</p>}
      {actions.dialog}
      {open && (
        <div className="border-t border-dotted border-line/60 px-2.5 pt-2 pb-2.5 text-[12px]">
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
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 border-t border-dotted border-line/60 pt-1.5 text-[11px]">
            {(byHand || s.place) && (
              <Fact label={t("Kind")}>
                <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
                  {byHand && (
                    <span
                      title={`${t("by hand")} · ${toolName}: ${t("Started outside CodeDeck: it ends where it runs")}`}
                      className="flex h-[18px] shrink-0 items-center gap-1 rounded border border-dashed border-slate-500/60 px-1 leading-none text-slate-300"
                    >
                      <User className="size-3 shrink-0" />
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
 * Where a session runs (an ended one: ran last), led from the deck or remote, and the way to the other place
 * (user, 2026-12-25): a click offers it instead of doing it, as it ends the running process.
 */
function Whereabouts({ deck, outside, open, onOpen }: { deck: boolean; outside: boolean; open: boolean; onOpen: (e: React.MouseEvent) => void }) {
  const Sign = deck ? DeckSign : outside ? SquareTerminal : RemoteSign;
  const word = deck ? t("Deck") : outside ? t("Outside") : t("Remote");
  return (
    // No tooltip while its menu is open: it lay over the menu and took the click
    <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={word} onClick={onOpen} title={open ? undefined : t("Runs here: {place} · click to go on elsewhere", { place: word })} className="action-text flex shrink-0 items-center gap-1 text-slate-300">
      <Sign className="size-3 shrink-0" />
      <span className="hidden @[15rem]/card:inline">{word}</span>
    </button>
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
          <span className="min-w-0 truncate text-slate-300">{s.model}</span>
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
function FoldedSessions({ sessions, earlier = [], title, hint, item, onTidied }: { sessions: Session[]; earlier?: Session[]; title: string; hint: string; item: (s: Session, earlier?: boolean) => ReactNode; onTidied?: (said: string | null) => void }) {
  const [open, setOpen] = useState(false);
  if (sessions.length + earlier.length === 0) return null;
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
        <span className="font-normal tracking-normal normal-case">{sessions.length + earlier.length}</span>
        {ask > 0 && <span className="shrink-0 rounded-full bg-changed/20 px-1.5 font-medium tracking-normal text-changed normal-case">{plural(ask, "asks", "ask")}</span>}
        {write > 0 && <span className="shrink-0 rounded-full bg-ai/15 px-1.5 font-medium tracking-normal text-ai normal-case">{plural(write, "writes here", "write here")}</span>}
      </button>
      {open && <ul className="flex flex-col gap-1.5 px-2 pt-1.5 pb-2">{sessions.map((s) => item(s))}</ul>}
      {open && earlier.length > 0 && (
        <>
          <div className="flex items-center justify-between pr-2 pl-3 text-[11px] text-slate-500">
            <span>
              {t("Earlier")} {earlier.length}
            </span>
            {onTidied && <TidyEarlier sessions={earlier} onDone={onTidied} />}
          </div>
          <ul className="flex flex-col gap-1.5 px-2 pt-1.5 pb-2">{[...earlier].sort((a, b) => b.last - a.last).map((s) => item(s, true))}</ul>
        </>
      )}
    </>
  );
}
