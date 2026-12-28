// The sessions of every project in the overview (E32, docs/PROJEKTE-UND-SESSIONS.md): a board with four lanes,
// what waits for you first, and the last turn of the chosen session, which opens in the middle of them. On purpose
// not the columns of a project window: one sees at a glance which of the two one has before one (user,
// 2026-12-27). It keeps sessions going; judging what they did stays in the project, so there are no files,
// diffs or drafts here.

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Globe, Monitor, Power, RotateCcw, SquareTerminal, X } from "lucide-react";
import { isTerminalDoor, openSession, stopSession, type OverviewProject, type Session } from "../backend";
import { arrivalAt } from "../arrival";
import { accountLook, useAccounts } from "../accounts";
import { shortId } from "../assistant";
import { waitsForYou, waitsSince } from "../attention";
import { plural, since, t } from "../i18n";
import { useGlide } from "../glide";
import { lanesOf, type Place, type SessionRow } from "../overviewModel";
import { useTalk } from "../talk";
import { useUnviewed } from "../unviewed";
import type { MenuItem } from "./ContextMenu";
import { shortNameOf } from "../groups";
import { ProjectMark, relevant } from "./OverviewApp";
import { finishedAt, lookOf, placeAt, StateSign, stateOf, stateWord } from "./StateSign";
import { AccountMark } from "./ProjectMark";
import { Composer } from "./views/conversation/Composer";
import { GlanceContext, useGlance } from "./views/conversation/glance";
import { LimitNote } from "./views/conversation/LimitNote";
import { CardAsk } from "./views/conversation/QuickAnswer";
import { Turns } from "./views/conversation/Turns";

export type Row = SessionRow<OverviewProject, Session>;

export const titleOf = (s: Session) => s.title ?? t("Session {id}", { id: shortId(s.id) });

/** The sessions of all projects that belong in the overview, each once: in the project it runs in. */
export function rowsOf(projects: OverviewProject[], now: number): Row[] {
  const rows = new Map<string, Row>();
  for (const project of projects)
    for (const s of project.state?.sessions ?? []) {
      if (rows.has(s.id) || !relevant(s, now)) continue;
      const waits = waitsForYou(s, now);
      const place = placeAt(s, now);
      rows.set(s.id, { project, session: s, place, waits, since: waits ? waitsSince(s) : place === "working" ? s.last : (finishedAt(s) ?? s.last), started: s.started });
    }
  return [...rows.values()];
}

/** Led from the deck: it can be answered here. */
const inDeck = (s: Session) => s.doors[0] === "deck";

/** Where a session is at home in its project: in its conversation; outside the deck it has none there, but its changes. */
export const homeOf = (s: Session) => arrivalAt(inDeck(s) ? "conversation" : "changes", s.id);

/** What it is about right now, in a line: its question, its step, the first words of what it said last. */
function lineOf({ session: s, place }: Row): string | null {
  if (place === "asks") return s.message;
  if (s.status === "working") return s.step;
  return s.report;
}

/** What it does, in a word of its colour, and since when. */
function State({ row, now }: { row: Row; now: number }) {
  const state = stateOf(row.session, now);
  return (
    <span title={stateWord(state)} className={`flex shrink-0 items-center gap-1 text-[11.5px] whitespace-nowrap ${lookOf(state).text}`}>
      {/* On a narrow card the project's name needs the room; the lane and the sign say it too */}
      <span className="@max-[300px]/card:hidden">{stateWord(state)} ·</span>
      {since(row.since, now)}
      <StateSign state={state} />
    </span>
  );
}

/** The board's columns, by what needs the user's attention (user, 2026-12-27): questions and finished turns do and
 *  always share the first one; what works stands in the middle, what rests last. With less room those two share one,
 *  and always while an answer is open (user, 2026-12-28: it depended on the width, which looked arbitrary). */
const COLUMNS: Place[][] = [["asks", "done"], ["working"], ["quiet"]];
const FEWER_COLUMNS: Place[][] = [
  ["asks", "done"],
  ["working", "quiet"],
];
/** What three columns need, so that a card still shows its project and its question, or two and an answer between them. */
const THREE_COLUMNS_PX = 900;

/** Has the board itself room for three columns? Its own width counts, not the window's: the list of projects and an
 *  open answer take theirs from it. */
function useRoomy(root: React.RefObject<HTMLElement | null>): boolean {
  const [roomy, setRoomy] = useState(true);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setRoomy(el.clientWidth >= THREE_COLUMNS_PX);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [root]);
  return roomy;
}

/**
 * The board of the sessions. An open answer (`children`) stands in the middle: on its left what needs the user, on its
 * right what goes on without them (user, 2026-12-28); with little room only the left stays. The arrow keys go from card to card, Enter opens one to answer it.
 */
export function Lanes({ rows, projects, now, chosen, onChoose, onMenu, children }: { rows: Row[]; projects: OverviewProject[]; now: number; chosen: string | null; onChoose: (id: string, answer: boolean) => void; onMenu: (e: React.MouseEvent, row: Row) => void; children?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const air = useRef<HTMLDivElement>(null);
  const answering = chosen !== null;
  const wide = useRoomy(root);
  const roomy = wide && !answering;
  const lanes = lanesOf(rows);
  const columns = (roomy ? COLUMNS : FEWER_COLUMNS).map((places) => places.map((p) => lanes.find((l) => l.place === p)!));
  const signature = `${roomy} ${answering} ${lanes.map((l) => l.rows.map((r) => r.session.id).join()).join("|")}`;
  useGlide(root, air, signature);

  // A card that changes its lane is drawn anew there: the keyboard goes with it
  const at = useRef<string | null>(null);
  const cardOf = (id: string) => root.current?.querySelector<HTMLElement>(`[data-overview-session="${CSS.escape(id)}"]`);
  useLayoutEffect(() => {
    if (at.current && document.activeElement === document.body) cardOf(at.current)?.focus({ preventScroll: true });
  }, [signature]);
  useEffect(() => {
    if (chosen) cardOf(chosen)?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const step = (e: React.KeyboardEvent) => {
    if (!e.key.startsWith("Arrow") || !(e.target as HTMLElement).dataset.overviewSession) return;
    e.preventDefault();
    const id = (e.target as HTMLElement).dataset.overviewSession!;
    const ids = columns.map((c) => c.flatMap((l) => l.rows.map((r) => r.session.id)));
    const lane = ids.findIndex((l) => l.includes(id));
    const place = ids[lane]?.indexOf(id) ?? 0;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") return cardOf(ids[lane]?.[place + (e.key === "ArrowDown" ? 1 : -1)] ?? "")?.focus();
    const by = e.key === "ArrowRight" ? 1 : -1;
    for (let l = lane + by; ids[l]; l += by) if (ids[l].length) return cardOf(ids[l][Math.min(place, ids[l].length - 1)])?.focus();
  };
  const words: Record<Place, { title: string; none: string }> = {
    asks: { title: t("Needs you"), none: t("No session asks you something.") },
    done: { title: t("Done lately"), none: t("Nothing was finished in the last hour.") },
    working: { title: t("At work"), none: t("No session is working.") },
    quiet: { title: t("Quiet"), none: t("No session rests.") },
  };
  return (
    <div
      ref={root}
      onKeyDown={step}
      onPointerDown={() => (at.current = null)}
      onFocus={(e) => (at.current = (e.target as HTMLElement).dataset.overviewSession ?? null)}
      className="relative flex min-h-0 min-w-0 flex-1 gap-3 overflow-hidden p-3"
    >
      {columns.map((column, i) => (
        <Fragment key={column[0].place}>
          {i === 1 && children}
          <div className={`min-h-0 flex-col gap-3 ${answering && i > 0 && !wide ? "hidden" : "flex"} ${answering ? "w-[23%] max-w-[330px] min-w-[240px] shrink-0" : "min-w-0 flex-1 basis-0"}`}>
            {column.map((lane, below) => {
              const { title, none } = words[lane.place];
              const empty = lane.rows.length === 0;
              const last = below === column.length - 1;
              return (
                // Without a surface or a colour of its own: with the colours of projects and states it was too much (user,
                // 2026-12-28); its sign tells it apart. Beside an open answer the lanes step back, but never the one with
                // questions: a new one must not be missed. As high as its cards; the upper one takes up to two thirds,
                // the lower one the rest, and each scrolls for itself
                <section
                  key={lane.place}
                  aria-label={title}
                  className={`flex min-h-0 flex-col overflow-hidden ${answering && lane.place !== "asks" ? "lane-back" : ""} ${last ? "flex-1" : `shrink-0 ${column[1].rows.length ? "max-h-[65%]" : "max-h-[85%]"}`}`}
                >
                  <h2 className={`flex shrink-0 items-center gap-2.5 px-2 font-semibold text-slate-100 ${answering ? "h-9 text-[14px]" : "h-11 text-[16px]"}`}>
                    {/* It moves while something lies in the lane (user, 2026-12-27) */}
                    <StateSign state={lane.place} moving={!empty} className={answering ? "size-4" : "size-5"} />
                    <span className="min-w-0 flex-1 truncate">{title}</span>
                    <span className="text-[12.5px] font-medium text-slate-500">{lane.rows.length}</span>
                  </h2>
                  {empty ? (
                    <p className="px-2 pb-3 text-[12px] text-slate-500">{none}</p>
                  ) : (
                    <ul className={`flex min-h-0 flex-col overflow-y-auto pt-0.5 pb-1 ${lane.place === "quiet" ? "gap-0.5" : "gap-2"}`}>
                      {lane.rows.map((row) => (
                        <Card key={row.session.id} row={row} now={now} name={shortNameOf(projects, row.project.path) ?? row.project.name} chosen={row.session.id === chosen} onChoose={(answer) => onChoose(row.session.id, answer)} onMenu={(e) => onMenu(e, row)} />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </Fragment>
      ))}
      <div ref={air} aria-hidden inert className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}

function Card({ row, now, name, chosen, onChoose, onMenu }: { row: Row; now: number; name: string; chosen: boolean; onChoose: (answer: boolean) => void; onMenu: (e: React.MouseEvent) => void }) {
  const line = lineOf(row);
  const answers = row.place === "asks" && inDeck(row.session);
  // Loud only what needs attention; at rest a line is enough
  const look = row.waits ? "bg-raised" : row.place === "quiet" ? "" : "bg-card";
  const quiet = row.place === "quiet";
  return (
    // Its project is what one looks for first (user, 2026-12-27): it heads the card, larger than the session's title;
    // its colour is only in its mark. The whole card chooses it; its answers stand beside the button, not in it. From the keyboard
    // (a click without a count) one goes on to write
    <li
      data-card={row.session.id}
      onClick={(e) => onChoose(e.detail === 0)}
      onContextMenu={onMenu}
      className={`@container/card shrink-0 cursor-pointer overflow-hidden rounded-lg border border-transparent has-[[data-overview-session]:focus-visible]:ring-2 has-[[data-overview-session]:focus-visible]:ring-ai ${look} ${chosen ? "border-brand! bg-raised!" : "hover:bg-overlay-hover"}`}
    >
      <button type="button" data-overview-session={row.session.id} aria-expanded={chosen} title={`${name}\n${titleOf(row.session)}\n${t("Click: its last turn · double click: open in the project")}`} className="block w-full text-left outline-none">
        {quiet ? (
          <span className="flex h-8 items-center gap-2 px-2">
            <ProjectMark project={row.project} size={18} />
            <span className="max-w-[60%] shrink-0 truncate font-semibold text-slate-200">{name}</span>
            <span className="min-w-0 flex-1 truncate text-slate-400">{titleOf(row.session)}</span>
            <span className="shrink-0 text-[11.5px] text-slate-500">{since(row.since, now)}</span>
          </span>
        ) : (
          <>
            <span className="flex h-8 items-center gap-2 px-2.5 pt-1">
              <ProjectMark project={row.project} size={22} />
              <span className={`min-w-0 flex-1 truncate text-[15px] font-bold ${row.waits ? "text-slate-50" : "text-slate-200"}`}>
                {name}
              </span>
              <State row={row} now={now} />
            </span>
            <span className="block px-3 pt-1 pb-2">
              <span className={`block truncate ${row.waits ? "font-medium text-slate-100" : "text-slate-300"}`}>{titleOf(row.session)}</span>
              {line && !answers && <span className={`text-[12px] text-slate-400 ${row.waits ? "line-clamp-2" : "block truncate"}`}>{line}</span>}
            </span>
          </>
        )}
      </button>
      {answers && (
        // Answering here is not choosing it: one stays with what one reads
        <div className="-mt-1 px-3 pb-2.5 text-[12px]" onClick={(e) => (e.target as HTMLElement).closest("button") && e.stopPropagation()}>
          <CardAsk session={row.session.id} fallback={line ?? ""} />
        </div>
      )}
    </li>
  );
}

/** The ways into a session and what can be done to its process, for its menu. */
export function sessionItems({ project, session: s }: Row, onError: (why: string) => void): MenuItem[] {
  const go = (door: "desktop" | "terminal" | "browser") => void openSession(project.path, s.id, door).catch((e) => onError(String(e)));
  const stop = (restart: boolean) => void stopSession(project.path, s.id, restart).catch((e) => onError(String(e)));
  return [
    ...(s.doors.includes("desktop") ? [{ icon: Monitor, label: t("Open in the desktop app"), run: () => go("desktop") }] : []),
    ...(s.doors.includes("browser") ? [{ icon: Globe, label: t("Open in the browser (Remote Control)"), run: () => go("browser") }] : []),
    ...(s.doors.some(isTerminalDoor) ? [{ icon: SquareTerminal, label: t("Open in a terminal"), run: () => go("terminal") }] : []),
    ...(s.actions.includes("restart") ? [{ icon: RotateCcw, label: t("Restart: same conversation, fresh process"), divider: true, run: () => stop(true) }] : []),
    ...(s.actions.includes("stop") ? [{ icon: Power, label: t("Stop (the conversation is kept and can be continued)"), divider: !s.actions.includes("restart"), run: () => stop(false) }] : []),
  ];
}

/** What the chosen session was asked and said last, where one answers it, and the way into its project: the one
 *  filled button here. */
export function SessionPane({ row, name, now, write, onOpen, onClose, onError }: { row: Row; name: string; now: number; write: boolean; onOpen: (view: string) => void; onClose: () => void; onError: (why: string) => void }) {
  const { project, session: s } = row;
  const glance = { open: () => onOpen(homeOf(s)), changes: () => onOpen(arrivalAt("changes", s.id)), write };
  return (
    <section aria-label={titleOf(s)} className="answer-in answer-lit flex min-h-0 min-w-[340px] flex-1 flex-col overflow-hidden rounded-xl border bg-base">
      <header className="zone-tabs flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-3">
        <ProjectMark project={project} size={26} />
        <h2 className="min-w-0 flex-1 text-[14px] font-semibold text-slate-100">
          <span className="block truncate leading-5 font-bold text-slate-50">{name}</span>
          <span className="block truncate text-[12px] leading-4 font-normal text-slate-300">{titleOf(s)}</span>
        </h2>
        <button type="button" onClick={glance.open} className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-brand-fill px-4 text-[13px] font-semibold text-on-accent hover:bg-brand-fill-hover">
          {t("Open in the project")}
          <ArrowRight className="size-4" />
        </button>
        <button type="button" aria-label={t("Close")} title={t("Close (Esc)")} onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-overlay-hover hover:text-slate-100">
          <X className="size-4" />
        </button>
      </header>
      <GlanceContext.Provider value={glance}>{inDeck(s) ? <InDeck key={s.id} row={row} now={now} /> : <Outside row={row} now={now} onError={onError} />}</GlanceContext.Provider>
    </section>
  );
}

/** How many files it changed that nobody viewed yet: the way to its changes. Answering makes none of them viewed. */
function Unviewed({ row: { project, session: s } }: { row: Row }) {
  const glance = useGlance();
  const files = useUnviewed(project.path, s, project.summary?.uncommitted);
  if (!files) return null;
  return (
    <button type="button" onClick={glance?.changes} title={t("Show its changes in the project")} className="action-text shrink-0 text-changed">
      {t("{files}, not viewed", { files: plural(files, "file changed", "files changed") })}
    </button>
  );
}

/** The account and model it runs with, and what it does. */
function Facts({ row, now }: { row: Row; now: number }) {
  const accounts = useAccounts();
  const { session: s } = row;
  const account = s.account ? accountLook(accounts, s.account) : null;
  return (
    <div className="flex items-center gap-2 text-[12px] text-slate-500">
      {account && <AccountMark account={account} size={14} />}
      <span className="min-w-0 flex-1 truncate">{[account?.name, s.model].filter(Boolean).join(" · ")}</span>
      <Unviewed row={row} />
      <State row={row} now={now} />
    </div>
  );
}

/** Led from the deck: its last turn with the parts of the conversation, and the field to answer in. */
function InDeck({ row, now }: { row: Row; now: number }) {
  const { project, session: s } = row;
  const { talk, open, known, interject } = useTalk(s.id);
  const state = project.state!;
  const color = state.identities.find((i) => i.id === s.id)?.color;
  if (!known) return null;
  return (
    <>
      <div className="shrink-0 border-b border-line px-4 py-1.5">
        <Facts row={row} now={now} />
      </div>
      {talk.turns.length > 0 || talk.trouble.length > 0 ? (
        <Turns session={s.id} talk={talk} root={project.path} color={color === undefined ? undefined : `var(--color-session-${color})`} onEnd={nothing} current={-1} onCurrent={nothing} wanted={null} pages={state.found.pages} />
      ) : (
        <Said row={row} />
      )}
      <LimitNote session={s} talk={talk} open={open} usage={state.usage} />
      <Composer session={s.id} harness={s.harness} talk={talk} open={open} joined={false} interjects={s.capabilities.interject && !!interject} />
    </>
  );
}
const nothing = () => {};

/** What its hooks told of its last turn: all there is of one that is not led from the deck. */
function Said({ row, children }: { row: Row; children?: ReactNode }) {
  const { session: s } = row;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[760px] flex-col gap-3 px-5 py-4 text-[13.5px]">
        {children}
        {s.prompt && <p className="selectable border-l-2 border-brand pl-3 whitespace-pre-wrap text-slate-100">{s.prompt}</p>}
        {s.status === "working" && s.step && <p className="border-y border-line py-1.5 text-[12.5px] text-ai">{s.step}</p>}
        {s.report && <p className="selectable whitespace-pre-wrap text-slate-200">{s.report}</p>}
        {row.place === "asks" && s.message && (
          <div className="rounded-lg border border-changed px-3.5 py-3">
            <p className="text-[12px] font-semibold text-changed">{t("It asks")}</p>
            <p className="selectable mt-1 whitespace-pre-wrap text-slate-100">{s.message}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Run in a terminal or by the desktop app: what it said last, and the ways to where it is answered. */
function Outside({ row, now, onError }: { row: Row; now: number; onError: (why: string) => void }) {
  const { session: s } = row;
  const doors = sessionItems(row, onError).slice(0, s.doors.filter((d, i) => d === "desktop" || d === "browser" || (isTerminalDoor(d) && s.doors.findIndex(isTerminalDoor) === i)).length);
  return (
    <>
      <Said row={row}>
        <Facts row={row} now={now} />
      </Said>
      <footer className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-2 text-[12px] text-slate-400">
        <span className="min-w-[220px] flex-1">{t("It runs outside the deck: answer it there.")}</span>
        {doors.map((d) => {
          const Icon = d.icon!;
          return (
            <button key={d.label} type="button" onClick={d.run} className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line px-2.5 text-slate-200 hover:bg-raised">
              <Icon className="size-3.5" />
              {d.label}
            </button>
          );
        })}
      </footer>
    </>
  );
}
