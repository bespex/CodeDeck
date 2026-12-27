// The sessions of every project in the overview (E32, docs/PROJEKTE-UND-SESSIONS.md): one list, what waits
// for you on top, and beside it what the chosen session was asked and said last. It keeps sessions going;
// judging what they did stays in the project, so there are no files, diffs or drafts here.

import { useEffect, useMemo, type ReactNode } from "react";
import { ArrowRight, Globe, Loader, Monitor, Power, RotateCcw, SquareTerminal } from "lucide-react";
import { isTerminalDoor, openSession, setMachineSetting, stopSession, type OverviewProject, type Session } from "../backend";
import { arrivalAt } from "../arrival";
import { accountLook, useAccounts } from "../accounts";
import { shortId } from "../assistant";
import { needsYou, waitsForYou, waitsSince } from "../attention";
import { plural, since, t } from "../i18n";
import { followMachine } from "../machine";
import { byProject, byUrgency, type Place, type SessionRow } from "../overviewModel";
import { store } from "../store";
import { useTalk } from "../talk";
import { useUnviewed } from "../unviewed";
import type { MenuItem } from "./ContextMenu";
import { shortNameOf } from "../groups";
import { colorOf, ProjectMark, relevant, statusOf } from "./OverviewApp";
import { AccountMark } from "./ProjectMark";
import { Composer } from "./views/conversation/Composer";
import { GlanceContext, useGlance } from "./views/conversation/glance";
import { LimitNote } from "./views/conversation/LimitNote";
import { CardAsk } from "./views/conversation/QuickAnswer";
import { Turns } from "./views/conversation/Turns";

export type Row = SessionRow<OverviewProject, Session>;

/** How the list is sorted. A setting of this computer, on trial: the list of projects beside it is by project already. */
type Sort = "urgency" | "project";
const SORT_KEY = "overviewSort";
const sorting = store<Sort>("urgency");
followMachine((m) => sorting.set(m[SORT_KEY] === "project" ? "project" : "urgency"));
function setSort(sort: Sort) {
  sorting.set(sort);
  void setMachineSetting(SORT_KEY, sort === "urgency" ? null : sort);
}

export const titleOf = (s: Session) => s.title ?? t("Session {id}", { id: shortId(s.id) });

/** The sessions of all projects that belong in the overview, each once: in the project it runs in. */
export function rowsOf(projects: OverviewProject[], now: number): Row[] {
  const rows = new Map<string, Row>();
  for (const project of projects)
    for (const s of project.state?.sessions ?? []) {
      if (rows.has(s.id) || !relevant(s, now)) continue;
      const waits = waitsForYou(s, now);
      const place: Place = waits ? "waits" : s.status === "working" ? "working" : "quiet";
      rows.set(s.id, { project, session: s, place, asks: needsYou(s) === "asks", since: waits ? waitsSince(s) : place === "working" ? s.last : (s.turnDone ?? s.last), started: s.started });
    }
  return [...rows.values()];
}

/** The rows as the list shows them, with a heading per section. */
function useSections(rows: Row[], projects: OverviewProject[]) {
  const sort = sorting.use();
  return useMemo(
    () =>
      sort === "urgency"
        ? byUrgency(rows).map((s) => ({ key: s.place as string, title: { waits: t("Needs you"), working: t("At work"), quiet: t("Quiet") }[s.place], project: null, rows: s.rows }))
        : byProject(rows, projects).map((s) => ({ key: s.project.path, title: shortNameOf(projects, s.project.path) ?? s.project.name, project: s.project, rows: s.rows })),
    [sort, rows, projects],
  );
}

/** Led from the deck: it can be answered here. */
const inDeck = (s: Session) => s.doors[0] === "deck";

/** Where a session is at home in its project: in its conversation; outside the deck it has none there, but its changes. */
export const homeOf = (s: Session) => arrivalAt(inDeck(s) ? "conversation" : "changes", s.id);

/** What it is about right now, in a line: its question, its step, the first words of what it said last. */
function lineOf({ session: s, asks }: Row): string | null {
  if (asks) return s.message;
  if (s.status === "working") return s.step;
  return s.report;
}

/** What it does, in a word of its colour, and since when. */
function State({ row, now }: { row: Row; now: number }) {
  const status = statusOf(row.session);
  return (
    <span className={`flex shrink-0 items-center gap-1 text-[11.5px] whitespace-nowrap ${status.className}`}>
      {row.place === "working" && <Loader className="size-3 animate-spin [animation-duration:2.5s]" />}
      {row.place === "waits" && !row.asks && <span className="size-2 rounded-full bg-added" />}
      {status.word} · {since(row.since, now)}
    </span>
  );
}

export function SessionList({ rows, projects, now, chosen, onChoose, onMenu }: { rows: Row[]; projects: OverviewProject[]; now: number; chosen: string | null; onChoose: (id: string) => void; onMenu: (e: React.MouseEvent, row: Row) => void }) {
  const sort = sorting.use();
  const sections = useSections(rows, projects);
  const order = sections.flatMap((s) => s.rows.map((r) => r.session.id));
  // Shown when the list opens or the choice moves with the arrow keys
  useEffect(() => {
    if (chosen) document.querySelector(`[data-overview-session="${CSS.escape(chosen)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [chosen]);
  const step = (e: React.KeyboardEvent) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const next = by && order[order.indexOf(chosen ?? "") + by];
    if (!next) return;
    e.preventDefault();
    onChoose(next);
    document.querySelector<HTMLElement>(`[data-overview-session="${CSS.escape(next)}"]`)?.focus();
  };
  const choice = (value: Sort, label: string) => (
    <button type="button" aria-pressed={sort === value} onClick={() => setSort(value)} className={`h-6 px-2 text-[11.5px] ${sort === value ? "bg-raised text-slate-100" : "text-slate-400 hover:text-slate-200"}`}>
      {label}
    </button>
  );
  return (
    <section aria-label={t("Sessions")} className="flex min-h-0 min-w-0 flex-col border-r border-line">
      <header className="zone-tabs flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
        <h2 className="flex-1 truncate text-[14px] font-semibold text-slate-100">{t("Sessions")}</h2>
        <div role="group" aria-label={t("Sort the sessions")} className="flex shrink-0 overflow-hidden rounded-md border border-line">
          {choice("urgency", t("Urgent"))}
          {choice("project", t("Project"))}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" onKeyDown={step}>
        {sort === "urgency" && !rows.some((r) => r.place === "waits") && <p className="px-1.5 pt-3 text-[12px] text-slate-500">{t("Nothing waits for you.")}</p>}
        {sections.map((section) => (
          <section key={section.key} aria-label={section.title}>
            <h3 className="flex items-center gap-1.5 px-1.5 pt-3 pb-1 text-[11.5px] font-semibold text-slate-400">
              {section.project && <span className="size-2 shrink-0 rounded-xs" style={{ background: colorOf(section.project) }} />}
              <span className="truncate">{section.title}</span>
              <span className="font-normal text-slate-500">{section.rows.length}</span>
            </h3>
            <ul className="flex flex-col gap-1">
              {section.rows.map((row) => (
                <SessionItem key={row.session.id} row={row} now={now} name={section.project ? null : (shortNameOf(projects, row.project.path) ?? row.project.name)} chosen={row.session.id === chosen} onChoose={() => onChoose(row.session.id)} onMenu={(e) => onMenu(e, row)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

function SessionItem({ row, now, name, chosen, onChoose, onMenu }: { row: Row; now: number; name: string | null; chosen: boolean; onChoose: () => void; onMenu: (e: React.MouseEvent) => void }) {
  const line = lineOf(row);
  const answers = row.asks && inDeck(row.session);
  return (
    // The whole row chooses it; its answers stand beside the button, not in it
    <li
      onClick={onChoose}
      onContextMenu={onMenu}
      className={`cursor-pointer rounded-lg border px-2.5 py-1.5 has-[[data-overview-session]:focus-visible]:ring-1 has-[[data-overview-session]:focus-visible]:ring-ai ${chosen ? "border-brand bg-brand/10" : row.place === "waits" ? "border-line bg-card hover:bg-raised" : "border-transparent hover:bg-raised"}`}
    >
      <button type="button" data-overview-session={row.session.id} aria-current={chosen || undefined} className="block w-full text-left outline-none">
        {name && (
          <span className="flex items-center gap-1.5 text-[11.5px] text-slate-400">
            <span className="size-2 shrink-0 rounded-xs" style={{ background: colorOf(row.project) }} />
            <span className="truncate">{name}</span>
          </span>
        )}
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium text-slate-100">{titleOf(row.session)}</span>
          <State row={row} now={now} />
        </span>
        {line && !answers && <span className="block truncate text-[12px] text-slate-400">{line}</span>}
      </button>
      {answers && (
        <div className="mt-1 text-[12px]">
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
export function SessionPane({ row, name, now, write, onOpen, onError }: { row: Row | undefined; name: string; now: number; write: boolean; onOpen: (view: string) => void; onError: (why: string) => void }) {
  if (!row)
    return (
      <section className="grid min-w-0 place-content-center gap-1 bg-base p-6 text-center">
        <p className="text-[15px] font-semibold text-slate-100">{t("No session is running")}</p>
        <p className="text-[12.5px] text-slate-400">{t("Open a project to start one there.")}</p>
      </section>
    );
  const { project, session: s } = row;
  const glance = { open: () => onOpen(homeOf(s)), changes: () => onOpen(arrivalAt("changes", s.id)), write };
  return (
    <section aria-label={titleOf(s)} className="flex min-h-0 min-w-0 flex-col bg-base">
      <header className="zone-tabs flex h-11 shrink-0 items-center gap-2 border-b border-line pr-2 pl-3">
        <ProjectMark project={project} size={22} />
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-slate-100">
          <span className="font-normal text-slate-400">{name} › </span>
          {titleOf(s)}
        </h2>
        <button type="button" onClick={glance.open} className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-brand-fill px-4 text-[13px] font-semibold text-on-accent hover:bg-brand-fill-hover">
          {t("Open in the project")}
          <ArrowRight className="size-4" />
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
        {row.asks && s.message && (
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
        <span className="min-w-0 flex-1">{t("It runs outside the deck: answer it there.")}</span>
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
