// The project bar (E8, docs/ENTSCHLACKEN.md 2): a narrow column of the projects one keeps at hand. The
// button on top opens the overview of projects and sessions and says how many wait in all of them (E32); a right
// click on it or on a free place of the bar lists every project in its groups (`Picker`: search, pin); the bar holds the pinned projects with mark and short name, and under a line, for a while, the projects that are not pinned but report: a session asks or
// finished a turn nobody looked at yet; the project this window shows stands there too while shown.
// The pinned ones stand in an order of their own, dragged here or moved in the menu (user, 2026-12-13): the order
// of the project management moves whole groups and can be sorted, neither should touch the bar.
// Window title, taskbar and desktop notice still tell as before.

import { BAR_HEIGHT } from "./StatusBar";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, History, LayoutGrid, ListTree, ListX, Pin, PinOff, Search } from "lucide-react";
import { Panel, QuickSettings } from "./HeaderBar";
import { usePopover } from "./ProjectHeader";
import { machineSettings, pinProjects, removeProject, reorderBar, setMachineSetting, setProject, type OverviewProject } from "../backend";
import { needsYou, useNow, waitsForYou } from "../attention";
import { lookOf, stateWord } from "./StateSign";
import { ProjectMark, recentOf, relevant, reportOf, useOverview, windowItems, type InWindow } from "./OverviewApp";
import { dropAt, followDrag, moved, type DropAt } from "../drag";
import { nameIn, sectionsOf, shortNameOf } from "../groups";
import { useContextMenu } from "./ContextMenu";
import { plural, t } from "../i18n";
import { followMachine } from "../machine";
import { store } from "../store";

/** What the bar holds (user, 2026-12-19): the pinned projects in an order of one's own, or, for many projects, the
 *  ones used last. A setting of this computer. */
export type BarMode = "pinned" | "recent";
const BAR_KEY = "projectBar";
const barMode = store<BarMode>("pinned");
followMachine((m) => barMode.set(m[BAR_KEY] === "recent" ? "recent" : "pinned"));
export const useBarMode = () => barMode.use();
export function setBarMode(mode: BarMode) {
  barMode.set(mode);
  void setMachineSetting(BAR_KEY, mode === "pinned" ? null : mode);
}

/** How many projects "Last used" shows. */
const LAST_USED = 10;

/** The projects used last: those open in a window are in use now and stand first, among themselves by name;
 *  then the others by when they were last shown. */
export function lastUsed(projects: OverviewProject[]): OverviewProject[] {
  const open = projects.filter((p) => p.label && !p.missing).sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  // One taken off my list stays off the bar, though it was used lately
  const before = recentOf(projects, null).filter((p) => !p.label && p.listed);
  return [...open, ...before].slice(0, LAST_USED);
}

const HEADING = "px-1.5 pt-1 pb-0.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase";

/** Pins once, the first time the bar is there: the projects shown last (user, 2026-12-03: "the last three"). */
const PINS_STARTED = "projectPins";
let pinsChecked = false;
function usePinsStarted(projects: OverviewProject[]) {
  useEffect(() => {
    if (pinsChecked || projects.length === 0) return;
    pinsChecked = true;
    void machineSettings().then((m) => {
      if (m[PINS_STARTED] || projects.some((p) => p.pinned)) return void setMachineSetting(PINS_STARTED, true);
      const first = recentOf(projects, null).slice(0, 3);
      // One after the other: each goes to the end of the bar
      void (async () => {
        await pinProjects(first.map((p) => p.path), true);
        await setMachineSetting(PINS_STARTED, true);
      })();
    });
  }, [projects]);
}

export function ProjectBar({ inWindow, onManage }: { inWindow: InWindow; onManage: () => void }) {
  const [projects, setProjects] = useOverview();
  const now = useNow();
  usePinsStarted(projects);
  // Where the list of every project opens: at a right click on a free place of the bar (user, 2026-12-03)
  const [picking, setPicking] = useState<{ x: number; y: number } | null>(null);
  const menu = useContextMenu();
  const mode = useBarMode();
  const recent = mode === "recent";
  // In "Last used" the bar keeps its own order: nothing to drag, nothing to pin
  const pinned = recent ? lastUsed(projects) : projects.filter((p) => p.pinned).sort((a, b) => (a.barPlace ?? 1e6) - (b.barPlace ?? 1e6));
  const order = pinned.map((p) => p.path);
  const list = useRef<HTMLUListElement>(null);
  // On the button of the overview: how many sessions wait, in all projects (E32)
  const waiting = projects.flatMap((p) => (p.state?.sessions ?? []).filter((x) => relevant(x, now) && waitsForYou(x, now)));
  const asking = waiting.some((x) => needsYou(x) === "asks");
  // "Last used" reads as a history (user, 2026-12-19): the open ones first with a stroke, a line, then the
  // others fading the longer ago they were used
  const openOnes = recent ? pinned.filter((p) => p.label).length : 0;
  const before = pinned.length - openOnes;
  const fadeOf = (i: number) => (!recent || i < openOnes || before < 2 ? 1 : 1 - (0.5 * (i - openOnes)) / (before - 1));
  const [drag, setDrag] = useState<{ from: string; over: DropAt | null; ghost: { left: number; top: number; width: number } } | null>(null);
  const arrange = (next: string[]) => {
    // Shown at once; the backend's answer follows with the next state
    setProjects(projects.map((p) => (p.pinned ? { ...p, barPlace: next.indexOf(p.path) } : p)));
    void reorderBar(next);
  };
  const press = (from: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    let over: DropAt | null = null;
    const head = e.currentTarget.getBoundingClientRect();
    const { clientX: x0, clientY: y0 } = e;
    followDrag(
      x0,
      y0,
      (m) => {
        over = dropAt([...(list.current?.querySelectorAll<HTMLElement>("li[data-project]") ?? [])], m.clientY);
        // Held where it was taken, so it hangs at the pointer (user, 2026-12-13)
        setDrag({ from, over, ghost: { left: m.clientX - (x0 - head.left), top: m.clientY - (y0 - head.top), width: head.width } });
      },
      (dragged) => {
        setDrag(null);
        const next = dragged && over && moved(order, from, over.path, over.line);
        if (next) arrange(next);
      },
    );
  };
  /** In the menu: one place up or down; not offered where there is none */
  const step = (p: OverviewProject, by: -1 | 1) => {
    const other = order[order.indexOf(p.path) + by];
    const next = other && moved(order, p.path, other, by < 0 ? "before" : "after");
    return { icon: by < 0 ? ArrowUp : ArrowDown, label: by < 0 ? t("Move up") : t("Move down"), disabled: !next, run: () => void (next && arrange(next)) };
  };
  const passing = projects.filter((p) => {
    if (order.includes(p.path)) return false;
    const r = reportOf(p, now);
    return p.path === inWindow.current || r.asks > 0 || r.done;
  });
  const dragged = drag && pinned.find((p) => p.path === drag.from);
  const nameOf = (p: OverviewProject) => shortNameOf(projects, p.path) ?? p.name;
  const entry = (p: OverviewProject, passingBy: boolean, i = 0) => (
    <BarEntry
      key={p.path}
      project={p}
      open={recent && !passingBy && !!p.label}
      fade={passingBy ? 1 : fadeOf(i)}
      name={nameOf(p)}
      shown={inWindow.current === p.path}
      passing={passingBy}
      recent={recent}
      report={reportOf(p, now)}
      dragging={drag !== null}
      dragged={drag?.from === p.path}
      line={drag?.over?.path === p.path && moved(order, drag.from, p.path, drag.over.line) ? drag.over.line : null}
      onPress={passingBy || recent ? undefined : (e) => press(p.path, e)}
      onOpen={(newWindow) => inWindow.onOpen(p.path, newWindow)}
      onMenu={(e) =>
        menu.open(e, p.name, [
          ...(passingBy || recent ? [] : [step(p, -1), step(p, 1)]),
          ...(recent ? [] : [{ icon: p.pinned ? PinOff : Pin, label: p.pinned ? t("Unpin from the bar") : t("Pin to the bar"), divider: !passingBy, run: () => void setProject(p.path, "pinned", !p.pinned) }]),
          ...windowItems(p, inWindow),
          ...(p.missing ? [{ icon: ListX, label: t("Take off my list (nothing on disk changes)"), run: () => void removeProject(p.path) }] : []),
          { icon: ListTree, label: t("Manage projects…"), divider: true, run: onManage },
        ])
      }
    />
  );
  return (
    <div
      data-project-bar
      title={t("Right click on a free place: all projects")}
      onContextMenu={(e) => (e.preventDefault(), setPicking({ x: e.clientX, y: e.clientY }))}
      className="flex min-h-0 w-full flex-1 flex-col items-center"
    >
      {picking && <Picker at={picking} projects={projects} inWindow={inWindow} onManage={onManage} onClose={() => setPicking(null)} />}
      {/* On top again (user, 2026-12-19: at the foot it was overlooked): all projects, and beside it what the
          bar holds, shown and switched in one (a sign on the button was too small). Inside the bar, so a right
          click here opens every project too */}
      {/* Two columns, as the logo and the menu above: the projects under the logo, the mode under the menu */}
      <div className={`grid ${BAR_HEIGHT} w-full shrink-0 grid-cols-2 place-items-center border-b border-line px-0.5`}>
        <button
          type="button"
          aria-label={t("Projects and sessions")}
          title={[t("The sessions of all projects, and every project · Ctrl+Shift+P"), waiting.length > 0 && t("{sessions} waiting for you · Ctrl+. goes to the next", { sessions: plural(waiting.length, "session") }), t("Right click: switch projects fast")].filter(Boolean).join("\n")}
          onClick={onManage}
          className="relative rounded-md p-1.5 text-slate-400 transition-colors hover:bg-raised hover:text-slate-100"
        >
          <LayoutGrid className="size-4" />
          {waiting.length > 0 && (
            <span className={`absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-[9px] leading-none font-bold text-[#14161a] ${asking ? "bg-changed" : "bg-added"}`}>
              {Math.min(waiting.length, 99)}
            </span>
          )}
        </button>
        <BarModeSelect />
      </div>
      <ul ref={list} className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto pt-1.5 pb-2 [scrollbar-width:none]">
        {pinned.map((p, i) => (
          <Fragment key={p.path}>
            {recent && i === openOnes && i > 0 && <li aria-hidden className="my-0.5 w-6 border-t border-line" />}
            {entry(p, false, i)}
          </Fragment>
        ))}
        {passing.length > 0 && (
          <>
            <li aria-hidden className="my-1 w-6 border-t border-line" />
            {passing.map((p) => entry(p, true))}
          </>
        )}
      </ul>
      {/* At the foot, in the row of the other columns' status bars: the quick settings, opening upwards */}
      <div onContextMenu={(e) => e.stopPropagation()} className={`zone-bar flex ${BAR_HEIGHT} w-full shrink-0 items-center justify-center border-t border-line bg-panel`}>
        <div className="relative">
          <QuickSettings inBar />
        </div>
      </div>
      {drag && dragged && (
        <div style={drag.ghost} className="surface-overlay pointer-events-none fixed z-50 flex flex-col items-center gap-0.5 rounded-md px-0.5 pt-1 pb-0.5 shadow-lg select-none">
          <span className="flex size-8 items-center justify-center">
            <ProjectMark project={dragged} size={24} />
          </span>
          <BarName name={nameOf(dragged)} className="text-slate-100" />
        </div>
      )}
      {menu.element}
    </div>
  );
}

/**
 * A project's name under its mark, on up to two lines (user, 2026-12-13): the bar is too narrow for
 * "ai-driven-development" on one. It breaks behind "-", "_" and ".", inside a word only where one is too long.
 * Wider than its button's inside, into the padding, and a little smaller with a long word: "development" needs both.
 */
function BarName({ name, className }: { name: string; className: string }) {
  const parts = name.split(/(?<=[-_.])(?=.)/);
  return (
    <span className={`line-clamp-2 w-[calc(100%+8px)] shrink-0 text-center ${parts.some((p) => p.length > 10) ? "text-[9px]" : "text-[10px]"} leading-3 tracking-tight wrap-anywhere ${className}`}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </span>
  );
}

function BarEntry(props: {
  project: OverviewProject;
  name: string;
  shown: boolean;
  passing: boolean;
  /** The bar shows the projects used last, not the pinned ones */
  recent: boolean;
  /** In "Last used": the project has a window open (a stroke at its side) */
  open: boolean;
  /** In "Last used": the longer ago, the fainter (1 = full) */
  fade: number;
  report: { asks: number; done: boolean };
  /** Some project of the bar is being dragged */
  dragging: boolean;
  dragged: boolean;
  /** Where the dragged project would land, seen from this one */
  line: "before" | "after" | null;
  /** Starts dragging; not for those passing by, they have no place of their own */
  onPress?: (e: React.PointerEvent) => void;
  onOpen: (newWindow: boolean) => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const { project: p, report } = props;
  const told = report.asks ? t("{n} asking", { n: report.asks }) : report.done ? t("A turn is done") : null;
  const why = !props.passing ? null : props.recent ? (props.shown ? null : t("Not among the last used: here until you looked at it")) : props.shown ? t("Not pinned: here while it is shown") : t("Not pinned: here until you looked at it");
  return (
    <li data-project={props.onPress ? p.path : undefined} className={`relative w-full px-1 ${props.dragged ? "opacity-35" : ""}`}>
      {props.open && <span aria-hidden title={t("Open in a window")} className="absolute top-2.5 left-0 h-5 w-[3px] rounded-r-full bg-slate-400" />}
      {props.line && <span className={`pointer-events-none absolute right-1 left-1 z-10 h-0.5 rounded-full bg-ai ${props.line === "before" ? "-top-[3px]" : "-bottom-[3px]"}`} />}
      <button
        type="button"
        // Quiet while one drags over it: no tooltip, no highlight
        title={props.dragging ? undefined : [p.name, told, why, p.missing ? t("The folder no longer exists · Click: what you can do") : t("Show it here · Ctrl+click or middle click: in a new window"), props.onPress && t("Drag: another place in the bar")].filter(Boolean).join("\n")}
        onPointerDown={props.onPress}
        // A folder that is gone cannot be shown: its menu says what is left to do
        onClick={(e) => (p.missing ? props.onMenu(e) : props.onOpen(e.ctrlKey || e.metaKey))}
        onAuxClick={(e) => e.button === 1 && !p.missing && props.onOpen(true)}
        onContextMenu={props.onMenu}
        // Faded but whole again under the pointer, and never while it asks or is done: that must stand out
        style={props.fade < 1 && !props.shown && !report.asks && !report.done ? { opacity: props.fade } : undefined}
        className={`flex w-full flex-col items-center gap-0.5 rounded-md px-0.5 pt-1 pb-0.5 transition-opacity hover:!opacity-100 ${props.dragging ? "cursor-grabbing" : ""} ${props.shown ? "project-shown bg-raised" : props.dragging ? "" : "hover:bg-raised/60"}`}
      >
        <span className={`relative flex size-8 items-center justify-center rounded-md ${p.missing ? "opacity-40 grayscale" : ""} ${props.shown ? "ring-2 ring-brand" : ""} ${props.passing ? "outline-1 outline-offset-1 outline-slate-500 outline-dashed" : ""}`}>
          <ProjectMark project={p} size={24} />
          {report.asks > 0 && (
            <span className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-changed px-0.5 text-[9px] leading-none font-bold text-[#14161a]">
              {Math.min(report.asks, 99)}
            </span>
          )}
          {!report.asks && report.done && <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel bg-added" />}
        </span>
        <BarName name={props.name} className={p.missing ? "text-slate-500 line-through" : props.shown ? "text-slate-100" : "text-slate-400"} />
      </button>
    </li>
  );
}

/** The width of one column of the picker, in pixels. */
const COLUMN = 290;

/**
 * Every project, in its groups as in the list, with search; a click shows it, the pin keeps it in the bar.
 * The groups spread over up to three columns so that the whole list fits on the screen without scrolling
 * (user, 2026-12-09); the number of columns is fixed when it opens, so the box does not jump while one
 * types. "Manage projects…" and what the bar holds stand on top, the search at the foot.
 */
export function Picker({ at: where, projects, inWindow, onManage, onClose }: { at: { x: number; y: number }; projects: OverviewProject[]; inWindow: InWindow; onManage: () => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const now = useNow();
  const mode = useBarMode();
  const needle = query.trim().toLowerCase();
  const found = useMemo(() => projects.filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.path.toLowerCase().includes(needle)), [projects, needle]);
  // In the groups of the list (folders of projects), as before (user, 2026-12-03); the pin tells the pinned
  const sections = sectionsOf(found);
  const order = sections.flatMap((x) => x.items);
  // Columns: as many as the list needs to fit the window's height, at most three and as many as its width allows
  const [columns, setColumns] = useState<number | null>(null);
  useLayoutEffect(() => {
    const ul = list.current;
    const b = box.current;
    if (!ul || !b || columns !== null) return;
    const chrome = b.offsetHeight - ul.offsetHeight;
    const room = window.innerHeight - 16 - chrome;
    const wide = Math.max(1, Math.floor((window.innerWidth - 28) / COLUMN));
    setColumns(Math.max(1, Math.min(3, wide, Math.ceil(ul.scrollHeight / Math.max(room, 1)))));
  }, [columns]);
  // At the click, kept inside the window, once the columns are set
  const [place, setPlace] = useState({ left: where.x, top: where.y });
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPlace({ left: Math.max(8, Math.min(where.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(where.y, window.innerHeight - r.height - 8)) });
  }, [where.x, where.y, columns]);
  useEffect(() => {
    setAt(0);
  }, [needle]);
  // A click outside closes it, and Escape wherever the focus is (user, 2026-12-03)
  useEffect(() => {
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && onClose();
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", escape, true);
    };
  }, [onClose]);
  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>(`[data-at="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const open = (p: OverviewProject, newWindow: boolean) => {
    if (p.missing) return;
    onClose();
    inWindow.onOpen(p.path, newWindow);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") (e.preventDefault(), setAt((i) => Math.min(order.length - 1, i + 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setAt((i) => Math.max(0, i - 1)));
    else if (e.key === "Enter" && order[at]) open(order[at], e.ctrlKey || e.metaKey);
  };
  const sectionOf = (p: OverviewProject) => sections.find((x) => x.items.includes(p))?.group ?? null;
  const row = (p: OverviewProject) => {
    const i = order.indexOf(p);
    const sessions = (p.state?.sessions ?? []).filter((s) => relevant(s, now));
    const r = reportOf(p, now);
    const state = p.missing ? { word: t("folder missing"), className: "text-problem" } : r.asks ? { word: stateWord("asks"), className: lookOf("asks").text } : r.done ? { word: stateWord("done"), className: lookOf("done").text } : sessions.length ? { word: plural(sessions.length, "session"), className: "text-slate-500" } : null;
    return (
      <li key={p.path}>
        <div
          role="option"
          aria-selected={i === at}
          data-at={i}
          tabIndex={-1}
          onMouseEnter={() => setAt(i)}
          onClick={(e) => open(p, e.ctrlKey || e.metaKey)}
          title={p.missing ? `${p.path}\n${t("The folder no longer exists")}` : p.path}
          className={`group flex h-8 cursor-pointer items-center gap-2 rounded-md px-1.5 ${i === at ? "bg-overlay-hover" : ""} ${inWindow.current === p.path ? "text-slate-100" : "text-slate-300"}`}
        >
          <ProjectMark project={p} size={18} />
          <span className={`min-w-0 flex-1 truncate ${p.missing ? "text-slate-500 line-through" : ""}`}>{nameIn(p.name, sectionOf(p))}</span>
          {/* Pins only where the bar holds the pinned ones */}
          {mode === "pinned" && (
            <button
              type="button"
              aria-label={p.pinned ? t("Unpin from the bar") : t("Pin to the bar")}
              title={p.pinned ? t("Unpin from the bar") : t("Pin to the bar")}
              onClick={(e) => (e.stopPropagation(), void setProject(p.path, "pinned", !p.pinned))}
              className={`shrink-0 rounded p-1 hover:bg-raised ${p.pinned ? "text-slate-300" : "text-slate-600 opacity-0 group-hover:opacity-100 group-aria-selected:opacity-100"}`}
            >
              <Pin className="size-3.5" />
            </button>
          )}
          {/* A column of its own, so the pins before it stand on one line (user, 2026-12-03) */}
          <span className={`w-[72px] shrink-0 truncate text-right text-[11px] ${state?.className ?? ""}`}>{state?.word}</span>
        </div>
      </li>
    );
  };
  const cols = columns ?? 1;
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t("All projects")}
      style={{ ...place, width: Math.max(cols * COLUMN, 470) + 12, visibility: columns === null ? "hidden" : undefined }}
      className="surface-overlay fixed z-50 flex max-h-[calc(100vh-16px)] flex-col rounded-lg p-1.5 text-[13px]"
    >
      {/* On top what one does with the list: manage it, and what the bar holds (user, 2026-12-19) */}
      <div className="mb-1.5 flex items-center gap-2 border-b border-overlay-line px-0.5 pb-1.5 text-[12px] text-slate-500">
        {/* Plain to see (user, 2026-12-09): the logo is not the only way there */}
        <button
          type="button"
          onClick={() => (onClose(), onManage())}
          title={t("All projects and their sessions; add, pin and remove projects · Ctrl+Shift+P")}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-overlay-line px-2 text-slate-200 hover:border-brand hover:bg-overlay-hover"
        >
          <ListTree className="size-3.5 text-brand" />
          {t("Manage projects…")}
        </button>
        <span className="ml-auto truncate">{t("Project bar")}</span>
        <BarModeChoice />
      </div>
      {/* The groups in columns, none split while it fits in one; room for a scrollbar only when even three are too few */}
      <ul ref={list} role="listbox" style={{ columnCount: cols, columnGap: 12 }} className="min-h-0 flex-1 overflow-y-auto">
        {sections.map((x) => (
          // Space below, not above: a group at the top of a column then starts level with the first one
          <li key={x.group ?? ""} role="group" aria-label={x.group ?? undefined} className="break-inside-avoid pb-2">
            {x.group !== null && <div className={HEADING}>{x.group}</div>}
            <ul>{x.items.map(row)}</ul>
          </li>
        ))}
        {order.length === 0 && <li className="px-1.5 py-2 text-[12px] text-slate-500">{t("No project matches")}</li>}
      </ul>
      {/* The search below the list, beside the button the picker opens from */}
      <div className="mt-1 flex items-center">
        <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-overlay-line bg-base px-2">
          <Search className="size-3.5 shrink-0 text-slate-500" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={keys}
            placeholder={t("Search projects…")}
            spellCheck={false}
            className="h-7 min-w-0 flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-600"
          />
        </label>
      </div>
    </div>
  );
}

/**
 * What the bar holds, as a choice (user, 2026-12-19: a bare pin read as "pin this", not as a state): its
 * sign on a set-in ground with ▾, a click lists both ways with a check at the one that holds.
 */
function BarModeSelect() {
  const mode = useBarMode();
  const menu = usePopover<HTMLDivElement>();
  const ways: [BarMode, typeof Pin, string][] = [
    ["pinned", Pin, t("Pinned")],
    ["recent", History, t("Last used")],
  ];
  const Sign = mode === "recent" ? History : Pin;
  return (
    <div ref={menu.ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        aria-label={t("Project bar")}
        title={`${t("Project bar")}: ${mode === "recent" ? t("Last used") : t("Pinned")}`}
        onClick={() => menu.setOpen(!menu.open)}
        className={`flex h-6 items-center rounded-md border border-line bg-base/60 pr-0.5 pl-1 text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100 ${menu.open ? "border-slate-500 text-slate-100" : ""}`}
      >
        <Sign className="size-3.5" />
        <ChevronDown className="size-2.5 text-slate-500" />
      </button>
      {menu.open && (
        <Panel width="w-[200px]" fromLeft>
          <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{t("Project bar")}</div>
          <div className="p-1 pt-0" role="radiogroup">
            {ways.map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={mode === id}
                onClick={() => (setBarMode(id), menu.setOpen(false))}
                className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-overlay-hover ${mode === id ? "text-slate-50" : "text-slate-300"}`}
              >
                <Icon className="size-4 text-slate-400" />
                <span className="flex-1">{label}</span>
                {mode === id && <Check className="size-3.5 text-ai" />}
              </button>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** The bar's two ways: the pinned projects, or the ones used last. Also under Settings → General. */
export function BarModeChoice() {
  const mode = useBarMode();
  const choices: [BarMode, string, string][] = [
    ["pinned", t("Pinned"), t("The bar holds the projects you pinned, in your order")],
    ["recent", t("Last used"), t("The bar holds the ten projects used last: open ones first, by name, then by when you last had them open")],
  ];
  return (
    <div className="flex h-7 shrink-0 items-center rounded-md border border-overlay-line p-0.5" role="radiogroup" aria-label={t("Project bar")}>
      {choices.map(([id, label, about]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={mode === id}
          title={about}
          onClick={() => setBarMode(id)}
          className={`flex h-full items-center rounded px-2 text-[12px] ${mode === id ? "bg-overlay-hover text-slate-100" : "text-slate-500 hover:text-slate-200"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
