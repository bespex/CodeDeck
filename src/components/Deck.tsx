import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { drawn } from "../perf";
import { hintKey, lookingAtWorkbench, outsideKey, pageKey, reportNews, useNews } from "../news";
import { Bell, CircleHelp } from "lucide-react";
import { goesOn, StateSign, stateWord } from "./StateSign";
import { ActivityView } from "./views/ActivityView";
import { ChangesView } from "./views/ChangesView";
import { ConversationView, NotHere } from "./views/conversation/ConversationView";
import { NoticesPanel } from "./NoticesPanel";
import { WorkbenchView } from "./views/WorkbenchView";
import { useScratchExpiry } from "../scratchExpiry";
import type { AssistantState, Snapshot } from "../backend";
import { projectHarness } from "../assistant";
import type { GitView } from "../git";
import { useHistory, type Point } from "../history";
import { useMarkers } from "../markers";
import { currentView, useView, viewAskedWithin, type ViewId } from "../view";

/** How soon after a project is shown its session in the deck may still make it open in Conversation. */
const OPENS_WITHIN = 5000;
import { plural, t } from "../i18n";
import { Tooltip, ToolTipBody } from "./Tooltip";
import { shownProject, usePerProject } from "../projectMemory";
import { ReviewHost } from "./ReviewPicker";
import { PassOnHost } from "./PassOnDialog";
import { FinishingHost } from "./views/conversation/Finishing";
import { NextLine } from "./NextLine";
import { useProjectLook } from "../projectLook";
import { shownIn, unseenDraftIn, useDeckSettings, useDraftSeen, useShownSession, useTalkFact } from "../talk";
import { useEscape } from "./DialogFrame";


/** Four views for the questions that come up when working with an assistant, from the order given to what came of it
 * (user, 2026-12-17: the conversation is the source of the changes); `who` is its name. */
const views: { id: ViewId; label: string; question: (who: string) => string; story: () => { says: string; hint: string } }[] = [
  { id: "conversation", label: "Conversation", question: () => t("What do you tell the session, what does it tell you?"), story: () => ({ says: t("The conversation with one AI session, led from CodeDeck instead of its terminal (unofficial): each turn with your prompt, what the session did, its answer and the files it wrote. What it asks you stands at the running turn."), hint: t("Choose the session in the sessions column, or with Alt+↓ and Alt+↑; Alt+W goes to the next one that waits. Ctrl+Enter sends; during a turn your prompt waits in line.") }) },
  { id: "workbench", label: "Workbench", question: () => t("What is planned, what was drafted?"), story: () => ({ says: t("On top the plan from your planning files (ROADMAP and TODO), the tasks of the current stage in their order. Below it the drafts of your AI sessions in the scratch folder, one entry per folder, with what made them. At the bottom, quietly, handovers and reviews, loose files and files left outside the project."), hint: t("Drag the tasks of the plan into a new order. Pin a draft to keep it, or move it into the project.") }) },
  { id: "changes", label: "Changes", question: (who) => t("What did {who} change?", { who }), story: () => ({ says: t("The way of your work from not committed to the remote: the files of each AI session since the last commit, then the commits not pushed yet, then the remote with the earlier commits and snapshots below it."), hint: t("Mark files as viewed once you have looked at them, commit and push right where they act, or open an earlier snapshot to go back to it.") }) },
  { id: "activity", label: "Activity", question: () => t("What did the sessions do, and what did it cost?"), story: () => ({ says: t("Looking back on the last 24 hours, 48 hours or 7 days. On top the usage of your accounts and what is left. Below every request you sent, across all AI sessions, with what came of it, and the timeline of when each session worked and waited. At the bottom how you worked with the AI: how much, how long, and where work waited for you."), hint: t("A request whose turn is not committed yet opens under Changes. Zoom the timeline with Ctrl and the mouse wheel.") }) },
];

interface Props {
  git: GitView;
  /** Selected in the file list */
  selected: string | null;
  assistant: AssistantState;
  /** Read once for the window (`App`), as the file list needs them too */
  snapshots: Snapshot[];
  reloadSnapshots: () => void;
}

export const Deck = memo(function Deck({ git, selected, assistant, snapshots, reloadSnapshots }: Props) {
  drawn("Deck");
  const [view, setView] = useView();
  // What is open on the way and the session filter come back with the project (projectMemory)
  const [point, setPoint] = usePerProject<Point>("point", () => ({ kind: "now" }));
  const [notices, setNotices] = useState(false);
  // Old scratch files go to the trash by the rules, whether or not the Workbench is open (U8.5)
  useScratchExpiry(assistant);
  const commits = useHistory(git.repos);
  const projectPath = useProjectLook(undefined)?.path;
  const marks = useMarkers();
  const news = useNews();
  // What the Workbench shows besides the scratch folder, for "new" (the scratch folder reports itself)
  useEffect(() => {
    reportNews("outside", assistant.found.outside.filter((f) => !f.fetched).map((f) => ({ key: outsideKey(f.path), time: f.at })));
    reportNews("pages", assistant.found.pages.map((p) => ({ key: pageKey(p.url), time: p.at })));
  }, [assistant.found]);
  useEffect(() => {
    if (marks.markers) reportNews("hints", marks.markers.map((m) => ({ key: hintKey(m.path, m.text), time: 0 })));
  }, [marks.markers]);
  // Looking at the Workbench: leaving it after a real look makes what is there seen
  useEffect(() => {
    lookingAtWorkbench(view === "workbench");
    return () => lookingAtWorkbench(false);
  }, [view]);
  const changed = git.changed;
  // Sessions led from the deck whose finished turn was not read yet; the one being read does not count
  const shownSession = useShownSession();
  // What the session shown in the Conversation tab is doing, at the tab: one sees it from the other tabs
  const talking = shownIn(assistant, shownSession);
  const deckId = talking?.doors[0] === "deck" ? talking.id : null;
  // A draft its last turn laid out and nobody looked at yet (T123): that is what the tab asks for then.
  // Read as one fact, so that the tabs do not draw again with every piece of streamed text
  useDraftSeen(deckId ?? "");
  const projectRoot = useProjectLook(undefined)?.path ?? "";
  const unseenDraft = useTalkFact(deckId, (st) => !!deckId && unseenDraftIn(deckId, st.talk, projectRoot, assistant.found.pages));
  const talkState =
    talking?.doors[0] !== "deck"
      ? null
      : talking.status === "waiting"
        ? // Its question stands right below, coloured: the tab does not say it again (user, 2026-12-24)
          view === "conversation"
          ? null
          : { word: stateWord("asks"), tone: "text-changed", sign: "asks" as const }
        : talking.status === "working"
          ? { word: stateWord("working"), tone: "text-ai", sign: "working" as const }
          : goesOn(talking)
            ? { word: stateWord("background"), tone: "text-ai", sign: "background" as const }
          : unseenDraft
            ? { word: t("View draft"), tone: "text-ai", sign: null }
            : talking.needs === "done" && !talking.seen
              ? { word: stateWord("done"), tone: "text-added", sign: "done" as const }
              : null;
  const unread = assistant.sessions.filter((s) => s.doors[0] === "deck" && s.needs === "done" && !s.seen && s.id !== talking?.id).length;
  // The Conversation tab is there only for a session led from the deck (user, 2026-12-18): then it is
  // where a project opens, else it is greyed out and its "?" says why and how to start one
  const canTalk = !!deckId;
  const [whyNot, setWhyNot] = useState(false);
  useEscape(() => setWhyNot(false), whyNot);
  const whyBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!whyNot) return;
    const away = (e: MouseEvent) => !whyBox.current?.contains(e.target as Node) && setWhyNot(false);
    window.addEventListener("mousedown", away);
    return () => window.removeEventListener("mousedown", away);
  }, [whyNot]);
  useEffect(() => {
    if (canTalk) setWhyNot(false);
  }, [canTalk]);
  // Ctrl+1..4 switches directly to the four tabs of the deck
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
      const index = Number(e.key) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= views.length) return;
      e.preventDefault();
      const target = views[index].id;
      if (target === "conversation" && !canTalk && currentView() !== "conversation") {
        setWhyNot(true);
        return;
      }
      setWhyNot(false);
      setView(target);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canTalk, setView]);
  const off = useDeckSettings().off;
  const converse = assistant.harnesses.some((h) => h.capabilities.converse && !off.includes(h.id));
  // A project opens in Changes (D14) unless a session led from the deck is there: then in Conversation.
  // Decided once per project and window, in the first seconds (the sessions are read after the window)
  const firstSeen = useRef(new Map<string, number>());
  useEffect(() => {
    if (!projectPath) return;
    const first = firstSeen.current.get(projectPath) ?? Date.now();
    firstSeen.current.set(projectPath, first);
    if (first < 0 || !canTalk) return;
    firstSeen.current.set(projectPath, -1);
    if (Date.now() - first < OPENS_WITHIN && currentView() === "changes" && !viewAskedWithin(OPENS_WITHIN)) setView("conversation");
  }, [projectPath, canTalk, setView]);
  // A session chosen that is not led from the deck, while its tab is open: on to Changes. A session
  // that ends while one reads it stays: its conversation is still worth reading.
  // If `shownSession` was just opened via `onTalkChanged` before `assistant.sessions` includes it yet,
  // keep the Conversation tab open instead of bouncing back to Changes.
  const chosen = useRef({ session: shownSession, project: shownProject() });
  useEffect(() => {
    const was = chosen.current;
    if (was.session === shownSession) return;
    chosen.current = { session: shownSession, project: shownProject() };
    // Changed with the project, not chosen: the next project opens where it was left
    if (was.project !== chosen.current.project) return;
    const knownInList = !shownSession || assistant.sessions.some((s) => s.id === shownSession);
    if (knownInList && !canTalk && currentView() === "conversation") setView("changes");
  }, [shownSession, canTalk, assistant.sessions, setView]);

  const select = (next: Point) => {
    setPoint(next);
    setView("changes");
  };

  // Snapshots of one session only, among the earlier states
  const [sessionFilter, setSessionFilter] = usePerProject<string | null>("sessionFilter", () => null);

  /** Unix seconds of a point, to put the older one first. */
  const timeOf = (repo: string, hash: string) =>
    commits.find((c) => c.repo === repo && c.commit.hash === hash)?.commit.at ??
    snapshots.find((s) => s.repo === repo && s.hash === hash)?.at ??
    0;
  /** Ctrl+click: the point shown and this one, as a comparison; alone if there is nothing to compare with. */
  const compare = (repo: string, hash: string) => {
    const kind = snapshots.some((s) => s.repo === repo && s.hash === hash) ? "snapshot" : "commit";
    if (point.kind === "now" || point.repo !== repo) return select({ kind, repo, hash });
    const other = point.kind === "compare" ? point.from : point.hash;
    if (other === hash) return select({ kind, repo, hash });
    const [from, to] = timeOf(repo, other) <= timeOf(repo, hash) ? [other, hash] : [hash, other];
    select({ kind: "compare", repo, from, to });
  };


  return (
    <main className="deck-stage relative flex min-h-0 min-w-0 flex-col bg-base">
      {/* "Review it" asked for where no sessions are at hand, e.g. the file list's menu */}
      {projectPath && <ReviewHost />}
      {projectPath && <PassOnHost />}
      {projectPath && <FinishingHost />}
      <Tooltip
        area
        className="block shrink-0"
        content={
          <ToolTipBody
            says={t("This is where the work happens, from left to right: watch what the AI sessions do (Activity), check what they changed (Changes) and collect what else came up (Workbench).")}
            hint={t("Changes shows the way from not committed to the remote, with the earlier commits and snapshots at its end.")}
          />
        }
      >
      <nav data-tour="deck-tabs"
        className="zone-tabs flex h-11 shrink-0 items-center gap-3 border-b border-line bg-panel px-2"
        role="tablist"
        aria-label={t("Deck views")}
      >
        {views.map(({ id, label, story }, index) => {
          const active = id === view;
          const shortcut = `${t("Ctrl")}+${index + 1}`;
          // Workbench: the files left outside the project, not fetched yet (since E5 @ai stands at the files)
          const workbench = assistant.found.outside.filter((f) => !f.fetched).length;
          // Conversation: the other sessions led from here that wait for an answer; the shown one says it
          // in words, and with the tab open they stand over the field (`Interjections`)
          const asking = view === "conversation" ? 0 : assistant.sessions.filter((s) => s.doors[0] === "deck" && s.status === "waiting" && s.id !== deckId).length;
          const badge =
            id === "conversation" && asking > 0
              ? asking
              : id === "changes" && changed > 0
              ? changed
              : id === "workbench" && workbench > 0
                ? workbench
                : undefined;
          // Each tab counts something else: the tooltip says what, so a number is never a riddle
          const counted = (tab: ViewId, n: number | undefined) => {
            const lines: string[] = [];
            if (tab === "conversation" && n) lines.push(t("The number: {what}.", { what: plural(n, "other session waiting for your answer", "other sessions waiting for your answer") }));
            if (tab === "changes" && n) lines.push(t("The number: {what}.", { what: plural(n, "file with uncommitted changes", "files with uncommitted changes") }));
            if (tab === "workbench") {
              const outside = assistant.found.outside.filter((f) => !f.fetched).length;
              const parts = [
                outside > 0 ? plural(outside, "file outside the project not fetched yet", "files outside the project not fetched yet") : null,
              ].filter((x): x is string => !!x);
              if (parts.length) lines.push(t("The number: {what}.", { what: parts.join(", ") }));
              if (news.count > 0) lines.push(t("The dot: {what} since your last look.", { what: plural(news.count, "new entry", "new entries") }));
            }
            if (tab === "conversation" && unread > 0) lines.push(t("The dot: {what}.", { what: plural(unread, "session with a finished turn you have not read", "sessions with a finished turn you have not read") }));
            return lines.length ? lines.join(" ") : null;
          };
          // Greyed out without a session of the deck; while one reads a conversation that ended, it stays
          const closed = id === "conversation" && !canTalk && !active;
          if (closed)
            return (
              <span key={id} className="flex shrink-0 items-center">
                <Tooltip pointer className="flex shrink-0" content={<ToolTipBody label={t(label)} says={t("Only for a session started in the deck. The ? says how to start one.")} />}>
                  <button type="button" role="tab" aria-selected={false} aria-disabled disabled className="flex h-7 shrink-0 cursor-default items-center rounded-md py-0 pr-1 pl-3 font-medium whitespace-nowrap text-slate-600">
                    {t(label)}
                  </button>
                </Tooltip>
                <button
                  type="button"
                  aria-label={t("Why is Conversation greyed out?")}
                  aria-expanded={whyNot}
                  title={t("Why is Conversation greyed out?")}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => setWhyNot(!whyNot)}
                  className={`rounded-md p-1 text-slate-500 hover:bg-raised hover:text-slate-200 ${whyNot ? "bg-raised text-slate-200" : ""}`}
                >
                  <CircleHelp className="size-3.5" />
                </button>
              </span>
            );
          return (
            <Tooltip
              key={id}
              pointer
              className="flex shrink-0"
              content={<ToolTipBody label={`${t(label)} (${shortcut})`} says={<>{story().says}{counted(id, badge) && <span className="mt-1.5 block text-slate-300">{counted(id, badge)}</span>}</>} hint={story().hint} />}
            >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setView(id)}
              className={`flex h-7 shrink-0 items-center gap-1.5 rounded-md px-3 font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ai ${
                active
                  ? "bg-raised text-slate-50 shadow-[inset_0_-2px_0_var(--color-brand)]"
                  : "text-slate-400 hover:bg-raised/70 hover:text-slate-100"
              }`}
            >
              {t(label)}
              {id === "workbench" && news.count > 0 && (
                <span title={plural(news.count, "new entry", "new entries")} className="size-1.5 shrink-0 rounded-full bg-brand" />
              )}
              {id === "conversation" && talkState && (
                <span title={t("{session}: {state}", { session: talking?.title ?? t("AI session"), state: talkState.word })} className={`flex items-center gap-1 text-[11px] font-normal ${talkState.tone}`}>
                  {talkState.sign ? <StateSign state={talkState.sign} className="size-3" /> : <span className="size-1.5 rounded-full bg-ai" />}
                  {talkState.word}
                </span>
              )}
              {id === "conversation" && unread > 0 && (
                <span title={plural(unread, "session with a finished turn you have not read", "sessions with a finished turn you have not read")} className="size-1.5 shrink-0 rounded-full bg-brand" />
              )}
              {badge !== undefined && (
                // Neutral: a count is not a call; the colour stays for the dot of what is new
                <span className="count-badge rounded-full bg-slate-500/20 px-1.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                  {badge}
                </span>
              )}
            </button>
            </Tooltip>
          );
        })}
        {/* The question the open view answers: whole or not at all, half a question says nothing */}
        <WholeOrNothing className="mr-2 ml-auto text-[12px] text-slate-400 italic">
          {views.find((v) => v.id === view)?.question(projectHarness(assistant).shortName)}
        </WholeOrNothing>
        <button
          type="button"
          aria-label={t("Notices and tips")}
          aria-expanded={notices}
          title={t("Notices and tips")}
          onClick={() => setNotices(!notices)}
          className={`rounded-md p-1.5 text-slate-400 hover:bg-raised hover:text-slate-100 ${notices ? "bg-raised text-slate-100" : ""}`}
        >
          <Bell className="size-4" />
        </button>
      </nav>
      </Tooltip>
      {whyNot && (
        <div ref={whyBox} className="absolute top-11 left-2 z-40 mt-1">
          <NotHere session={talking} converse={converse && (!talking || talking.capabilities.converse)} root={projectPath ?? ""} floating onDone={() => setWhyNot(false)} />
        </div>
      )}

      <NextLine project={projectPath} />

      <div className="flex min-h-0 flex-1">
        <section data-tour="deck-view" className="min-w-0 flex-1 overflow-y-auto" role="tabpanel">
          {view === "conversation" && <ConversationView assistant={assistant} />}
          {view === "activity" && <ActivityView assistant={assistant} git={git} snapshots={snapshots} />}
          {view === "changes" && (
            <ChangesView
              git={git}
              point={point}
              commits={commits}
              snapshots={snapshots}
              sessionFilter={sessionFilter}
              onSessionFilter={setSessionFilter}
              onRestored={() => {
                reloadSnapshots();
                git.refresh();
              }}
              selected={selected}
              onShowNow={() => setPoint({ kind: "now" })}
              onSelect={setPoint}
              onCompare={compare}
              assistant={assistant}
            />
          )}
          {view === "workbench" && <WorkbenchView assistant={assistant} />}
        </section>
      </div>
      {notices && <NoticesPanel assistant={assistant} git={git} view={view} onClose={() => setNotices(false)} />}
    </main>
  );
});

/** A line that is shown only when it fits entirely; measured, because CSS can only cut it off. */
function WholeOrNothing({ className, children }: { className: string; children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => setFits(el.scrollWidth <= el.clientWidth + 1);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [children]);
  return (
    <span ref={box} className={`min-w-0 flex-1 overflow-hidden text-right whitespace-nowrap ${fits ? "" : "invisible"} ${className}`}>
      {children}
    </span>
  );
}
