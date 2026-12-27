import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, ArrowLeft, ArrowRight, Bell, ChevronDown, CircleCheck, Filter, GitBranch, GripVertical, Keyboard, LayoutGrid, ListChecks, Map as MapIcon, Menu, MousePointerClick, PencilRuler, Pin, Plus, Reply, Search, SlidersHorizontal } from "lucide-react";
import { machineSettings, setMachineSetting, windowHelp, type AssistantState } from "../backend";
import { closeDialog, openDialog } from "../dialogs";
import { t } from "../i18n";
import { currentView, openView, type ViewId } from "../view";

/** A guided tour through the real project window (docs/KONZEPT.md 4.8 "Tutorial"): one part after
 *  the other is lit, the rest dimmed, and a card beside it says what the part is for. Parts are found
 *  by their `data-tour` mark; a part that is not there (no roadmap: no "Next up") is left out. */

interface Step {
  /** Where the light falls; `null`: no part, the card in the middle (start and end) */
  area: (() => DOMRect | null) | null;
  title: () => string;
  question?: () => string;
  says: () => ReactNode;
  points?: () => [ReactNode, ReactNode][];
  extra?: (assistant: AssistantState) => ReactNode;
  /** The tab of the deck shown while the step is lit */
  view?: ViewId;
}

const rectOf = (mark: string) => {
  const el = document.querySelector<HTMLElement>(`[data-tour="${mark}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
};

/** The smallest rectangle around all the parts found. */
function around(...marks: string[]): DOMRect | null {
  const all = marks.map(rectOf).filter((r): r is DOMRect => !!r);
  if (!all.length) return null;
  const left = Math.min(...all.map((r) => r.left));
  const top = Math.min(...all.map((r) => r.top));
  return new DOMRect(left, top, Math.max(...all.map((r) => r.right)) - left, Math.max(...all.map((r) => r.bottom)) - top);
}

const icon = (Icon: typeof Plus) => <Icon className="size-3.5" />;
const key = (k: string) => <kbd className="rounded border border-line bg-base px-1 font-mono text-[10px] text-slate-300">{k}</kbd>;

const logo = <img src="/codedeck.svg" alt="" className="size-3.5" />;

/** The steps go through the window as one reads it, from left to right: projects, sessions, files, then
 *  the deck with its tabs (user, 2026-12-04); where a step is about a tab of the deck, the deck shows
 *  that tab while the step is lit. */
const STEPS: Step[] = [
  {
    area: null,
    title: () => t("A round with CodeDeck"),
    says: () => t("CodeDeck runs beside your coding agent and keeps an eye on your *AI sessions*. You write your prompts in the *chat* of each session as ever, or right here in the *Conversation* tab.\n\nCodeDeck shows you what the sessions do, what they changed and what is planned next, and copies references to files and sessions for you to paste into the chat.\n\nCome along through the window, *from left to right*."),
  },
  {
    area: () => rectOf("projects"),
    title: () => t("Your projects"),
    question: () => t("Where am I, and is something going on elsewhere?"),
    says: () => t("Here are the projects you *pinned*, each with its mark and a short name. A number on a mark: an AI session there asks you something; a dot: it has finished.\n\nA project you did not pin shows *for a while below the line* when one of its sessions reports, until you looked at it. A click shows a project in this window; *Ctrl+Tab* takes you back to the previous one."),
    points: () => [
      [logo, t("The CodeDeck logo opens the welcome with the computer check; a red dot on it: something CodeDeck needs is missing")],
      [icon(LayoutGrid), t("The button under the logo opens the overview: every project and the sessions of all of them, those that wait for you first; the number on it says how many wait. The choice beside it (▾) says what the bar holds: a pin for the pinned projects, a clock for the ones used last")],
      [icon(MousePointerClick), t("A right click on a free spot of the bar lists every project to switch fast")],
      [icon(Menu), t("Beside the logo, the CodeDeck menu: settings, welcome, this tour, keyboard shortcuts, manual, close project")],
      [icon(SlidersHorizontal), t("At the foot of the bar, the quick settings: do not disturb, notifications, all settings")],
      [icon(Keyboard), <>{key(t("Ctrl+Shift+P"))} {t("opens and closes the overview; there you also add, pin and remove projects")}</>],
    ],
  },
  {
    // The column above the prepared prompts: header, usage and the sessions
    area: () => {
      const column = rectOf("sessions");
      const below = rectOf("prompts");
      return column && below ? new DOMRect(column.left, column.top, column.width, below.top - column.top) : column;
    },
    title: () => t("Start an AI session"),
    question: () => t("How do I get the AI working, and what is it doing?"),
    says: () => t("Here you see all *AI sessions* of this project with their status, in the order they were started.\n\nYou start a session with *New session* at the top of this column, or as usual in your terminal. Either way it shows up here with its first step.\n\nEach session shows whether it is working, asks you something or has finished its turn, together with its question or what it said last. Sessions that have ended are under *“Earlier”*."),
    points: () => [
      [icon(Plus), t("starts an AI session with a new conversation")],
      [icon(ChevronDown), t("Beside the account's name you choose the account the AI sessions run with.")],
      [icon(Reply), t("When an AI session asks, “Answer” takes you to where it runs: the terminal, the desktop app or the Conversation tab. When a turn is done, “Turn” shows what it changed. “Continue” takes up an ended conversation again.")],
      [icon(MousePointerClick), t("A right click on a session's sign gives it a colour and short name of your choice.")],
    ],
    extra: (assistant) => (assistant.sessions.length === 0 ? <SampleSession /> : null),
  },
  {
    area: () => rectOf("files"),
    title: () => t("All files of the project"),
    question: () => t("Where is what, and how do I look at it?"),
    says: () => t("Here is the *whole project*, every file and folder, not only what the AI touched. A file an AI session changed carries its sign; a circle shows whether you looked at the change, *@ai* how many comments for the AI are still open.\n\nThe *search* at the bottom finds files anywhere in the project by their name. The *funnel* beside it narrows the list down: what changed, which session wrote it, what is marked, and also ignored or hidden files.\n\nA *double click* opens a file in the viewer that suits it, such as Marq for Markdown; the right mouse button offers *Open with* your editor or another program, and renaming, moving and the trash. A selected file shows its *file card* below: history, last commits, preview."),
    points: () => [
      [icon(Search), t("Search the project: finds files by name, also in folders that are closed")],
      [icon(Filter), t("The funnel: only changed files, those of one session, those with comments or flags, the guide files; the filters you chose stand as chips")],
      [icon(Pin), t("Pin files and folders you need often: they stay above the tree.")],
      [icon(GitBranch), t("In the middle of the toolbar: the branch with the git actions and the log of every git command CodeDeck ran")],
      [icon(Keyboard), <>{key(`${t("Ctrl")}+G`)} {t("opens the git actions of the project's repository")}</>],
    ],
  },
  {
    area: () => around("deck-tabs", "deck-view"),
    view: "conversation",
    title: () => t("Talk to a session here: Conversation"),
    question: () => t("What do you tell the session, what does it tell you?"),
    says: () => t("A session started *In the deck* has no terminal: you lead it in the tab *Conversation*. Each turn shows your prompt, what the session did, its answer and the files it wrote; what it asks you stands at the running turn.\n\nA click on a session in the sessions column shows its conversation. *Ctrl+Enter* sends; during a turn your prompt waits in line.\n\nThis way is *unofficial*: it uses an interface of the coding agent that is not documented and may change with an update. Sessions in the terminal stay as they are."),
    points: () => [
      [icon(Plus), t("New session ▾: choose “In the deck” instead of “In the terminal”")],
      [icon(Keyboard), <>{key(t("Esc"))} {key(t("Esc"))} {t("stops the running turn")}</>],
    ],
  },
  {
    area: () => around("deck-tabs", "deck-view"),
    view: "changes",
    title: () => t("When a turn is done: Changes"),
    question: () => t("What did the AI change?"),
    says: () => t("The deck on the right has *four tabs*: first the conversation with a session led from here, then one for each question of a round. A *turn* is everything an AI session does on one of your prompts, until it has finished and waits for you again.\n\nThe tab *Changes* shows the *way* of your work: first what is not committed yet, by the AI session that wrote it, then the commits not pushed yet, then the remote.\n\nYou can also *commit and push by hand* right here, without a terminal."),
    extra: () => <WayStations />,
    points: () => [
      [icon(CircleCheck), t("With “Viewed” you mark a file you have looked at. If it changes again afterwards, CodeDeck tells you.")],
      [icon(Anchor), t("Below the remote are the earlier states: commits and snapshots. CodeDeck takes a snapshot when an AI session makes changes, and you can go back to it.")],
      [icon(Keyboard), t("With Ctrl+click on two points you compare them.")],
    ],
  },
  {
    area: () => rectOf("next"),
    view: "changes",
    title: () => t("Next up"),
    question: () => t("What is planned next?"),
    says: () => t("This line shows the *current stage* of the project's plan, how far it is, and the *next task*.\n\nThe plan stands in two files at the top of the project: *ROADMAP.md* lists the stages with their tasks in the order of work, *TODO.md* holds every task with its details, the open questions and the ideas. You and your AI sessions keep them up to date; CodeDeck reads them.\n\nA click on the task opens the *plan in the Workbench*."),
    points: () => [
      [icon(MapIcon), t("Point at the task: open it in ROADMAP.md or TODO.md, or copy a reference to paste into the chat")],
      [icon(ListChecks), t("Point at the stage: all its tasks and which are done")],
    ],
  },
  {
    area: () => around("deck-tabs", "deck-view"),
    view: "workbench",
    title: () => t("Plan and drafts: Workbench"),
    question: () => t("What is planned, what was drafted?"),
    says: () => t("On top is the *plan*: the tasks of the current stage. *Drag* a task to give the stage a new order; CodeDeck writes it into ROADMAP.md.\n\nBelow are the *drafts*. CodeDeck tells the AI to put drafts, test data and throwaway scripts into the scratch folder *.scratch/* of the project, each draft in a folder of its own. Each draft is one entry, with the viewer its files open in. What you want to keep you move into the project."),
    points: () => [
      [icon(GripVertical), t("Drag the tasks into a new order, or put one first with “Make it next”. Each task is copied as a reference with one click.")],
      [icon(PencilRuler), t("A draft: a folder in .scratch/, its main files on top. Pages the AI sessions published stand with their draft.")],
      [icon(Pin), t("A pinned draft stays on top and is never tidied up.")],
    ],
  },
  {
    area: () => around("deck-tabs", "deck-view"),
    view: "activity",
    title: () => t("Looking back: Activity"),
    question: () => t("What have the sessions done?"),
    says: () => t("The tab *Activity* looks back on the last hours or days. If your coding agent states it, you see its *usage* on top: how much of your account's allowance is used and what is left.\n\nBelow it *every request* you sent, across all AI sessions, with what came of it, and a *timeline* of when each session worked and waited for you."),
    points: () => [[icon(Bell), t("The bell beside the tabs shows the latest events, tips for the open tab and what CodeDeck found on this computer.")]],
  },
  {
    area: null,
    title: () => t("That's the round"),
    says: () => t("You start an AI session, follow it, look at what it changed, write your next prompt in its chat and commit: that is a *round with CodeDeck*.\n\nEvery symbol explains itself in its *tooltip* when you point at it.\n\nThe keyboard shortcuts, this tour and the welcome are always in the *CodeDeck menu* at the top left, beside the logo."),
  },
];

/** A text in its paragraphs, parted by an empty line; anything else as one paragraph. A term in
 *  `*…*` stands out a little, so the eye finds the topic it looks for (user, 2026-11-21). */
function paragraphs(text: ReactNode) {
  if (typeof text !== "string") return <p>{text}</p>;
  return text.split("\n\n").map((part, i) => (
    <p key={i}>
      {part.split(/\*([^*]+)\*/).map((piece, j) => (j % 2 ? <span key={j} className="font-medium text-slate-50">{piece}</span> : piece))}
    </p>
  ));
}

/** In the first project window of a start: once, until turned off. A hidden window asks again when it gets the focus. */
export function useWindowHelp() {
  useEffect(() => {
    let done = false;
    const ask = () =>
      !done &&
      void windowHelp().then((due) => {
        if (!due) return;
        done = true;
        openDialog({ kind: "windowHelp" });
      });
    ask();
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, []);
}

const CARD_WIDTH = 380;
const GAP = 16;

/** The tour over the window. */
export function WindowHelp({ assistant }: { assistant: AssistantState }) {
  // Whether a step's part is there is asked anew at each turn: some parts show only once their data is there
  // git has answered that the project has a repository
  const present = (s: Step) => !s.area || !!s.area();
  const [at, setAt] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [off, setOff] = useState(false);
  // The card's height, measured: beside a part it moves up as far as it must to stay in the window
  const card = useRef<HTMLElement>(null);
  const [cardHeight, setCardHeight] = useState(460);
  useLayoutEffect(() => {
    const h = card.current?.offsetHeight;
    if (h && h !== cardHeight) setCardHeight(h);
  });
  const step = STEPS[at];
  const last = at === STEPS.length - 1;
  const parts = STEPS.filter((s) => s.area && present(s));

  // The deck follows the tour; at its end it shows again the tab it showed before
  const [before] = useState(currentView);
  useEffect(() => () => openView(before), [before]);
  useEffect(() => {
    if (step.view) openView(step.view);
  }, [step]);

  useEffect(() => void machineSettings().then((m) => setOff(m.windowHelp === false)), []);
  const turnOff = (v: boolean) => {
    setOff(v);
    void setMachineSetting("windowHelp", v ? false : null);
  };

  const measure = useCallback(() => setRect(step.area?.() ?? null), [step]);
  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  /** The next step from `from` in direction `by` whose part is there. */
  const go = (from: number, by: 1 | -1) => {
    let i = from + by;
    while (i > 0 && i < STEPS.length - 1 && !present(STEPS[i])) i += by;
    return Math.min(Math.max(i, 0), STEPS.length - 1);
  };
  const next = () => (last ? closeDialog() : setAt((a) => go(a, 1)));
  const back = () => setAt((a) => go(a, -1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDialog();
      else if (e.key === "ArrowRight" || e.key === "Enter") next();
      else if (e.key === "ArrowLeft") back();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // The card beside the lit part, on the side with room; else in the middle
  const W = window.innerWidth;
  const H = window.innerHeight;
  let left = (W - CARD_WIDTH) / 2;
  let top: number | undefined;
  if (rect) {
    if (W - rect.right >= CARD_WIDTH + 2 * GAP) left = rect.right + GAP;
    else if (rect.left >= CARD_WIDTH + 2 * GAP) left = rect.left - GAP - CARD_WIDTH;
    top = Math.max(GAP, Math.min(rect.top + 24, H - cardHeight - GAP));
  }

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal aria-label={t("A round with CodeDeck")}>
      {/* The light: a frame around the part, the rest dimmed by its shadow; without a part all is dimmed */}
      <div
        className="pointer-events-none fixed rounded-lg ring-2 ring-brand transition-all duration-300 ease-out"
        style={
          rect
            ? { left: rect.left + 3, top: rect.top + 3, width: rect.width - 6, height: rect.height - 6, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.6)" }
            : { left: W / 2, top: H / 2, width: 0, height: 0, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.6)", borderWidth: 0, ["--tw-ring-shadow" as string]: "0 0 #0000" }
        }
      />
      <section
        ref={card}
        style={{ left, width: CARD_WIDTH, ...(top === undefined ? { top: "50%", transform: "translateY(-50%)" } : { top }) }}
        className="surface-overlay fixed flex max-h-[calc(100vh-32px)] flex-col overflow-hidden rounded-xl text-[13px] text-slate-300 shadow-2xl transition-[left,top] duration-300"
      >
        <div className="flex flex-col gap-2.5 overflow-y-auto px-5 pt-4 pb-3">
          {step.area && (
            <span className="text-[11px] font-semibold tracking-wider text-brand-soft uppercase">
              {t("Step {n} of {total}", { n: parts.indexOf(step) + 1, total: parts.length })}
            </span>
          )}
          <h2 className="text-[16px] font-semibold text-slate-50">{step.title()}</h2>
          {step.question && <p className="-mt-1.5 text-slate-400 italic">{step.question()}</p>}
          {/* A new aspect, a new paragraph: the texts part them with an empty line (user, 2026-11-21) */}
          {paragraphs(step.says())}
          {step.extra?.(assistant)}
          {last && (
            <label className="mt-1 flex cursor-pointer items-center gap-2 text-[12px] text-slate-300">
              <input type="checkbox" checked={off} onChange={(e) => turnOff(e.target.checked)} />
              {t("Don't show this at start")}
            </label>
          )}
          {step.points && (
            <ul className="flex flex-col gap-1.5 text-[12px] [&_b]:font-medium [&_b]:text-slate-100">
              {step.points().map(([mark, text], i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded bg-raised px-0.5 text-slate-200">{mark}</span>
                  <span className="pt-px">{text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="flex items-center gap-2 border-t border-overlay-line px-4 py-2.5">
          {/* No dots for the steps: "Step n of total" says it, and ten of them pushed the buttons out of the card */}
          {!last && (
            <button type="button" onClick={closeDialog} className="rounded px-1.5 py-0.5 text-[12px] text-slate-400 hover:bg-overlay-hover hover:text-slate-100">
              {t("Skip")}
            </button>
          )}
          <span className="ml-auto flex gap-2">
            {at > 0 && (
              <button type="button" onClick={back} className="flex items-center gap-1 rounded-md px-2.5 py-1 text-slate-200 hover:bg-overlay-hover">
                <ArrowLeft className="size-3.5" />
                {t("Back")}
              </button>
            )}
            <button type="button" onClick={next} autoFocus className="flex items-center gap-1 rounded-md bg-brand-fill px-3 py-1 font-medium text-on-accent hover:bg-brand-fill-hover">
              {at === 0 ? t("Start") : last ? t("Let's go") : t("Next")}
              {!last && <ArrowRight className="size-3.5" />}
            </button>
          </span>
        </footer>
      </section>
    </div>
  );
}

/** What a session looks like in the list, for a project without sessions yet: an example, not data. */
function SampleSession() {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="pointer-events-none flex gap-2.5 rounded-lg border border-changed/50 bg-area-wait p-2.5" aria-hidden>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-raised text-[12px] font-semibold text-slate-200">A</span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium text-slate-100">{t("Fix the tests")}</span>
            <span className="ml-auto shrink-0 rounded-full bg-changed/20 px-1.5 text-[11px] text-changed">{t("asks · 3 min")}</span>
          </div>
          <span className="text-[12px] text-changed">{t("May I run the tests?")}</span>
          <span className="self-end rounded border border-changed/60 px-1.5 text-[11px] text-changed">{t("Answer")}</span>
        </div>
      </div>
      <span className="text-[11px] text-slate-500">{t("This is how an AI session looks in the list once it runs.")}</span>
    </div>
  );
}

/** The way's three stations as short pieces of line. */
function WayStations() {
  const piece = (line: string, dot: string, label: string) => (
    <span className="flex items-center gap-2.5 text-[12px]">
      <span className="relative flex h-6 w-[18px] shrink-0 justify-center">
        <span className={`h-full w-0.5 ${line}`} />
        <span className={`absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full ${dot}`} />
      </span>
      {label}
    </span>
  );
  return (
    <div className="flex flex-col">
      {piece("bg-brand", "bg-brand", t("not committed yet"))}
      {piece("bg-brand/40", "border-2 border-brand/70 bg-panel", t("committed, not pushed"))}
      {piece("bg-slate-500", "bg-slate-400", t("on the remote"))}
    </div>
  );
}
