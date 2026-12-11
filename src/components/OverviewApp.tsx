import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  ArrowDownAZ,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Ellipsis,
  Menu,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  ListPlus,
  ListX,
  Loader,
  Monitor,
  Pin,
  PinOff,
  Plus,
  Power,
  RotateCcw,
  Search,
  Shapes,
  SquareTerminal,
  X,
} from "lucide-react";
import {
  openPanel,
  openPath,
  openSettings,
  openTerminalIn,
  openUrl,
  openWelcome,
  isTerminalDoor,
  toggleOverview,
  pendingSession,
  addProject,
  addProjectsIn,
  focusProject,
  onOverviewChanged,
  openSession,
  overviewState,
  pickFolder,
  quit,
  removeProject,
  reorderProjects,
  setProject,
  showProject,
  sortProjects,
  stopSession,
  toggleProjectWindow,
  type OverviewProject,
  type PlanLine,
  type Session,
} from "../backend";
import { elsewhereOf, shortId, type SessionMark } from "../assistant";
import { accountLook, useAccounts } from "../accounts";
import { usePending } from "../pending";
import { AccountMark, MarkPicker, ProjectMark as SharedMark } from "./ProjectMark";
import { needsYou, useNow, waitsForYou } from "../attention";
import { GoBadge, SessionBadge } from "./SessionBadge";
import { HoverTools, Tool, ToolGap } from "./RowTools";
import { useContextMenu, type MenuItem } from "./ContextMenu";
import { plural, t } from "../i18n";
import { loadCollapsed, markName, nameIn, saveCollapsed, sectionsOf, shortNameOf, type Section } from "../groups";
import { HOME_URL, manualUrl } from "./Dialogs";
import { copyDiagnostics, reportProblem } from "./HeaderBar";
import { store } from "../store";

// The project management (T44, user 2026-12-04; draft in .scratch/projektverwaltung, variant B): my
// projects as cards, one card per group. The groups come from the folders the projects lie in
// (`groups.ts`), nothing to set up. A click selects a project and shows its details beside the
// cards, a double click opens it. The same view is the start page (a window of its own while no
// project window is open) and, in a project window, a dialog over the window (logo, Ctrl+Shift+P,
// "Manage projects…"). The project bar keeps the projects at hand, its right-click picker switches
// fast; here they are kept.

/**
 * Where the list is shown and what opening a project does there: in a project window it shows the
 * project in this window (Ctrl: a new one); on the start page it brings the project's window to the
 * front or opens it, and the start page steps back.
 */
export interface InWindow {
  /** The project this window shows */
  current: string | null;
  /** Shows a project here or in a new window; `view` opens a view of the deck as well */
  onOpen: (path: string, newWindow: boolean, view?: string) => void;
  /** The list is the whole window: the start page, shown while no project window is open */
  full?: boolean;
}

/** The start page: the window without a project. Opening brings the project's window to the front
 *  or opens it, and the start page steps back. */
export const START_PAGE: InWindow = {
  current: null,
  full: true,
  onOpen: (path, _newWindow, view) =>
    void overviewState()
      .then((all) => {
        const label = all.find((p) => p.path === path)?.label;
        return label ? focusProject(label, view) : showProject(path);
      })
      .then(() => toggleOverview())
      .catch((e) => tell(String(e))),
};
const InWindowContext = createContext<InWindow>(START_PAGE);

/** The projects shown lately, newest first; with `current`, without that one (Ctrl+Tab: the one before). */
export function recentOf(projects: OverviewProject[], current: string | null): OverviewProject[] {
  return projects
    .filter((p) => p.recent !== null && p.path !== current)
    .sort((a, b) => (a.recent ?? 0) - (b.recent ?? 0));
}

/**
 * The state of every project, one copy per window: the backend says it changed at every hook event
 * of any session, and each user of the hook (project list, project bar, header, App) asked for it on
 * its own (2026-12-04: three times per event in every window). A hidden window asks again only when
 * it shows (the start page waits in the tray).
 */
const shared = store<OverviewProject[]>([]);
/** How many components show it: with none, nothing is asked for */
let users = 0;
let stopShared: (() => void) | null = null;
const publish = (projects: OverviewProject[]) => shared.set(projects);

/**
 * Each project with only the sessions that run in it: an umbrella project (~/projects/bespex) hears
 * the sessions of the listed projects below it, and they below those of the umbrella; in the list a
 * session counts once, where it runs (user, 2026-12-04: CodeDeck and bespex both said "working").
 */
function ownOnly(projects: OverviewProject[]): OverviewProject[] {
  return projects.map((p) => {
    if (!p.state) return p;
    const sessions = p.state.sessions.filter((s) => !elsewhereOf(p.path, s.home ?? s.cwd, projects));
    return sessions.length === p.state.sessions.length ? p : { ...p, state: { ...p.state, sessions } };
  });
}

function startShared(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stale = false;
  const load = () => {
    if (document.visibilityState === "hidden") return void (stale = true);
    stale = false;
    overviewState()
      // Asked for after each change anywhere, mostly in another project: the same list is kept when
      // nothing in it changed, so that what shows it is not drawn again for nothing
      .then((p) => {
        if (users === 0) return;
        const next = ownOnly(p);
        shared.set((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      })
      .catch(() => {});
  };
  const shown = () => document.visibilityState === "visible" && stale && load();
  load();
  // Several changes in a row (a turn ends: status, files, snapshot) are asked for once
  const stop = onOverviewChanged(() => {
    clearTimeout(timer);
    timer = setTimeout(load, 200);
  });
  document.addEventListener("visibilitychange", shown);
  return () => {
    clearTimeout(timer);
    stop();
    document.removeEventListener("visibilitychange", shown);
  };
}

/** Keeps the state of every project, asked again whenever the backend says it changed. */
export function useOverview(): [OverviewProject[], (p: OverviewProject[]) => void] {
  const projects = shared.use();
  useEffect(() => {
    users++;
    if (!stopShared) stopShared = startShared();
    return () => {
      users--;
      if (users === 0 && stopShared) {
        stopShared();
        stopShared = null;
      }
    };
  }, []);
  return [projects, publish];
}

/** How far the pointer moves before a press on a project becomes dragging it, in pixels. */
const DRAG_FROM = 5;

/** My projects with `from` moved to just before or after `to`; `null` when nothing would change. */
function moved(paths: string[], from: string, to: string, line: "before" | "after"): string[] | null {
  if (from === to) return null;
  const rest = paths.filter((p) => p !== from);
  const at = rest.indexOf(to) + (line === "after" ? 1 : 0);
  const next = [...rest.slice(0, at), from, ...rest.slice(at)];
  return next.join("\n") === paths.join("\n") ? null : next;
}

const titleOf = (s: Session) => s.title ?? t("Session {id}", { id: shortId(s.id) });
const markOf = (s: Session, elsewhere: ReturnType<typeof elsewhereOf> = null): SessionMark => ({ color: `var(--color-session-${s.color})`, short: s.short, title: s.title, elsewhere });

/** What a session is doing, in one word and its colour. */
export function statusOf(s: Session): { word: string; className: string } {
  const needs = needsYou(s);
  if (needs === "asks") return { word: t("asks"), className: "text-changed" };
  if (s.status === "working") return { word: t("working"), className: "text-ai" };
  if (needs === "done") return { word: t("done"), className: "text-added" };
  return { word: t("idle"), className: "text-slate-500" };
}

/** The project's mark, as chosen in the picker; its first letter on its colour until then. */
export function ProjectMark({ project, size = 20 }: { project: OverviewProject; size?: number }) {
  return <SharedMark mark={project.mark} color={project.color} name={markName(project.path, project.name)} size={size} />;
}

/** How long a session whose process is not known stays in the overview after its last sign of life. */
const RECENT_MS = 60 * 60_000;

/**
 * Whether a session belongs in the overview (user, 2026-11-17: old ones crowded it): its process
 * still runs, or, where that is not known, it was active within the hour or waits for you. Ended
 * ones and those whose process is gone stay in the project window under "Earlier".
 */
export function relevant(s: Session, now: number): boolean {
  if (s.status === "ended" || s.alive === false) return false;
  if (s.alive === true) return true;
  return needsYou(s) === "asks" || now - s.last < RECENT_MS;
}

/** What a project tells: how many sessions ask, whether a finished turn waits to be seen. */
export function reportOf(p: OverviewProject, now: number): { asks: number; done: boolean } {
  const sessions = (p.state?.sessions ?? []).filter((s) => relevant(s, now) && waitsForYou(s, now));
  return { asks: sessions.filter((s) => needsYou(s) === "asks").length, done: sessions.some((s) => needsYou(s) === "done") };
}

/** `M2 Limits per client · 1 open question · 2 ideas`: empty when there is nothing to say. */
function planLine(plan: PlanLine): string {
  return [plan.stage, plan.questions > 0 && plural(plan.questions, "open question"), plan.tasks > 0 && plural(plan.tasks, "task"), plan.ideas > 0 && plural(plan.ideas, "idea")]
    .filter(Boolean)
    .join(" · ");
}

/** A path as one reads it: the home folder as `~`. */
const homeShort = (path: string) => path.replace(/^\/(home|Users)\/[^/]+/, "~");

/** Says for a moment what happened or why something did not work. */
let tellListener: ((text: string | null) => void) | null = null;
const tell = (text: string) => tellListener?.(text);

/** Copies a command or path and says so: nothing CodeDeck runs is out of sight. */
function copyText(text: string) {
  void navigator.clipboard.writeText(text).then(() => tell(t("Copied: {command}", { command: text })));
}

/** Puts every folder inside a chosen one on my list, and says how many. */
async function addAllIn() {
  const path = await pickFolder();
  if (!path) return;
  try {
    const [added, known] = await addProjectsIn(path);
    const parts = [t("Added: {projects}", { projects: plural(added, "project") }), known ? t("on the list already: {n}", { n: known }) : ""];
    tell(parts.filter(Boolean).join(" · "));
  } catch (e) {
    tell(String(e));
  }
}

/** Takes a project into my list; its window stays closed until it is needed. */
async function addOne() {
  const path = await pickFolder();
  if (path) await addProject(path).catch((e) => tell(String(e)));
}

/** "Open a project…" (E8): a folder goes on my list and opens, here or as the start page opens projects. */
async function openOne(target: InWindow) {
  const path = await pickFolder();
  if (!path) return;
  try {
    await addProject(path);
    target.onOpen(path, false);
  } catch (e) {
    tell(String(e));
  }
}

// ── Groups ────────────────────────────────────────────────────────────────────

/** A section of the list as a card: its key (for folding), title, folder and colour. */
interface Card {
  key: string;
  title: string;
  /** The folder of the group, shown in its head; none for the loose projects */
  folder: string | null;
  /** A tooltip for the head */
  about?: string;
  color: string;
  items: OverviewProject[];
  /** Its group, for the names of its projects without the group's prefix */
  group: string | null;
  umbrella: string | null;
}

/** A project's colour as its mark shows it: the colour chosen for the mark, else its own. */
const colorOf = (p: OverviewProject) => p.mark?.color ?? p.color;

/** A group's colour: the most common colour of its projects (user, 2026-12-04), so the card looks like
 *  what is in it; on a tie the one that comes first. */
function groupColor(items: OverviewProject[]): string {
  const counts = new Map<string, number>();
  for (const p of items) counts.set(colorOf(p), (counts.get(colorOf(p)) ?? 0) + 1);
  let best = "var(--color-line)";
  let most = 0;
  for (const [color, n] of counts) if (n > most) [best, most] = [color, n];
  return best;
}

/** The folder a section's projects share: the group's own folder or the parent of its projects. */
function folderOf(section: Section<OverviewProject>): string | null {
  if (!section.group) return null;
  if (section.umbrella) return section.umbrella;
  const parents = section.items.map((p) => p.path.slice(0, p.path.lastIndexOf("/")));
  let common = parents[0] ?? "";
  for (const p of parents) while (common && p !== common && !p.startsWith(`${common}/`)) common = common.slice(0, common.lastIndexOf("/"));
  return common || null;
}

function cardsOf(projects: OverviewProject[]): Card[] {
  return sectionsOf(projects).map((s) => {
    const listed = s.items[0]?.listed ?? true;
    if (s.group) return { key: s.group, title: s.group, folder: folderOf(s), color: groupColor(s.items), items: s.items, group: s.group, umbrella: s.umbrella };
    return listed
      ? { key: ":loose", title: t("Without a group"), folder: null, about: t("Projects whose folder holds no other project of your list"), color: "var(--color-line)", items: s.items, group: null, umbrella: null }
      : { key: ":others", title: t("Not on your list"), folder: null, about: t("An AI session runs here; the project is not on your list"), color: "var(--color-line)", items: s.items, group: null, umbrella: null };
  });
}

/** The marks of what waits: a pill with the number that ask, a dot for a finished turn. */
function Waits({ asks, done }: { asks: number; done: boolean }) {
  return (
    <>
      {asks > 0 && (
        <span title={t("{n} asking", { n: asks })} className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-changed px-1 text-[10px] leading-none font-bold text-[#14161a]">
          {Math.min(asks, 99)}
        </span>
      )}
      {done && <span title={t("A turn is done")} className="size-2.5 shrink-0 rounded-full bg-added" />}
    </>
  );
}

/**
 * "Sort by name" asks first: it replaces the order of every group, and the order dragged by hand
 * cannot be had back (user, 2026-12-04).
 */
function SortButton({ count }: { count: number }) {
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asking) return;
    // Escape closes the question only, not the dialog behind it: caught before the dialog hears it
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), e.preventDefault(), setAsking(false));
    const press = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setAsking(false);
    window.addEventListener("keydown", key, true);
    document.addEventListener("mousedown", press);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("mousedown", press);
    };
  }, [asking]);
  const sort = () => {
    setAsking(false);
    void sortProjects().catch((e) => tell(String(e)));
  };
  return (
    <div ref={box} className="relative">
      <button type="button" className={toolButton} aria-expanded={asking} title={t("Sort all projects by name")} onClick={() => setAsking((a) => !a)}>
        <ArrowDownAZ className="size-4" />
        {/* A narrow window keeps the icon; the label would break into three lines */}
        <span className="whitespace-nowrap max-[1000px]:sr-only">{t("Sort by name")}</span>
      </button>
      {asking && (
        <div role="dialog" aria-label={t("Sort by name")} className="absolute top-full right-0 z-30 mt-1.5 w-72 rounded-lg border border-line bg-card p-3 shadow-xl">
          <p className="text-[12.5px] font-medium text-slate-100">{t("Sort all {projects} by name?", { projects: plural(count, "project") })}</p>
          <p className="mt-1 text-[12px] text-slate-400">{t("Every group gets the order A to Z. The order you set by dragging is lost and cannot be restored.")}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setAsking(false)} className="h-7 rounded-md px-2.5 text-[12px] text-slate-300 hover:bg-overlay-hover">
              {t("Cancel")}
            </button>
            {/* Not the default: Enter must not sort by accident */}
            <button type="button" onClick={sort} className="h-7 rounded-md bg-brand-fill px-2.5 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover">
              {t("Sort")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Width a card column needs at least, and the gap between columns, in pixels. */
const COLUMN_MIN = 300;
const COLUMN_GAP = 12;

/** How many card columns fit the area, followed as it changes size. */
function useColumns(area: React.RefObject<HTMLDivElement | null>): number {
  const [columns, setColumns] = useState(2);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const inner = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setColumns(Math.max(1, Math.floor((inner + COLUMN_GAP) / (COLUMN_MIN + COLUMN_GAP))));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [area]);
  return columns;
}

/**
 * The cards in columns, each card into the column that is shortest so far, in the order of the list
 * (CSS columns put most cards into the first column and carried a card's margin to the top of the
 * next, user 2026-12-04). A card is as high as its head and its rows.
 */
function columnsOf<T>(cards: T[], count: number, rows: (card: T) => number): T[][] {
  const columns: T[][] = Array.from({ length: Math.max(1, count) }, () => []);
  const heights = columns.map(() => 0);
  for (const card of cards) {
    const i = heights.indexOf(Math.min(...heights));
    columns[i].push(card);
    // Head 40 px, a row 37 px, the gap 12 px: the shape of `GroupCard`
    heights[i] += 52 + rows(card) * 37;
  }
  return columns;
}

// ── The view ──────────────────────────────────────────────────────────────────

type Filter = "all" | "pinned" | "waiting";

const toolButton = "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] text-slate-300 hover:bg-overlay-hover hover:text-slate-100";
const iconButton = "grid size-8 place-items-center rounded-md text-slate-400 hover:bg-overlay-hover hover:text-slate-100";

/**
 * The project management. `onClose`: it is a dialog over a project window (Escape and × close it);
 * without, it is the start page.
 */
export default function OverviewApp({ inWindow = START_PAGE, onClose }: { inWindow?: InWindow; onClose?: () => void }) {
  const [projects, setProjects] = useOverview();
  const now = useNow();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  // The projects selected, in the order they were picked; one alone shows its details
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const [picking, setPicking] = useState<{ name: string; color: string; mark: OverviewProject["mark"]; paths: string[] } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const menu = useContextMenu();

  // As the backend names the window (tray.rs), in case the web view's title shows through
  useEffect(() => void (inWindow.full && (document.title = t("CodeDeck – Overview"))), [inWindow.full]);

  const needle = query.trim().toLowerCase();
  const passes = useCallback(
    (p: OverviewProject) => {
      if (needle && !p.name.toLowerCase().includes(needle) && !p.path.toLowerCase().includes(needle)) return false;
      if (filter === "pinned") return !!p.pinned;
      if (filter === "waiting") {
        const r = reportOf(p, now);
        return r.asks > 0 || r.done;
      }
      return true;
    },
    [needle, filter, now],
  );
  // The groups come from all projects, so that searching does not regroup them; then each is filtered
  const cards = useMemo(() => cardsOf(projects).map((c) => ({ ...c, shown: c.items.filter(passes) })), [projects, passes]);
  const order = cards.flatMap((c) => (collapsed.has(c.key) && !needle ? [] : c.shown)).map((p) => p.path);
  const byPath = useMemo(() => new Map(projects.map((p) => [p.path, p])), [projects]);
  const listed = projects.filter((p) => p.listed);
  const groupCount = cards.filter((c) => c.group).length;
  const waiting = projects.filter((p) => {
    const r = reportOf(p, now);
    return r.asks > 0 || r.done;
  }).length;
  const detail = selected.length === 1 ? byPath.get(selected[0]) : undefined;
  const area = useRef<HTMLDivElement>(null);
  const columns = useColumns(area);

  // A project gone from the list is no longer selected
  useEffect(() => setSelected((old) => (old.every((p) => byPath.has(p)) ? old : old.filter((p) => byPath.has(p)))), [byPath]);

  const fold = (key: string) =>
    setCollapsed((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      saveCollapsed(next);
      return next;
    });
  const allFolded = cards.length > 0 && cards.every((c) => collapsed.has(c.key));
  const foldAll = () => {
    const next = allFolded ? new Set<string>() : new Set(cards.map((c) => c.key));
    saveCollapsed(next);
    setCollapsed(next);
  };

  const select = (path: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    if (e.shiftKey && anchor.current) {
      const [a, b] = [order.indexOf(anchor.current), order.indexOf(path)].sort((x, y) => x - y);
      if (a >= 0) return setSelected((old) => [...new Set([...old, ...order.slice(a, b + 1)])]);
    }
    anchor.current = path;
    if (e.ctrlKey || e.metaKey) setSelected((old) => (old.includes(path) ? old.filter((p) => p !== path) : [...old, path]));
    else setSelected([path]);
  };
  const open = (path: string, newWindow: boolean) => {
    if (!projects.find((q) => q.path === path)?.missing) inWindow.onOpen(path, newWindow);
  };

  // Escape steps back one thing at a time: the search, the selection, then the dialog; Ctrl+F searches
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("[role=menu],[role=dialog][aria-modal]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
        return;
      }
      if (e.key !== "Escape") return;
      if (document.activeElement === search.current && query) setQuery("");
      else if (selected.length) setSelected([]);
      else onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query, selected.length, onClose]);

  // Dragging a project within its group: which one, where it would land, its ghost at the pointer
  const [drag, setDrag] = useState<{ from: string; over: { path: string; line: "before" | "after" } | null; ghost: { left: number; top: number; width: number } } | null>(null);
  const mine = listed.map((p) => p.path);
  const follow = (from: string, group: string, x0: number, y0: number, head: DOMRect) => {
    let active = false;
    let over: { path: string; line: "before" | "after" } | null = null;
    const move = (e: PointerEvent) => {
      if (!active) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < DRAG_FROM) return;
        active = true;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        window.getSelection()?.removeAllRanges();
      }
      // The row of its group under the pointer; above the first or below the last, that one
      const rows = [...document.querySelectorAll<HTMLElement>(`li[data-project][data-group="${CSS.escape(group)}"]`)];
      const boxes = rows.map((r) => r.getBoundingClientRect());
      const at = boxes.findIndex((b) => e.clientY >= b.top && e.clientY < b.bottom);
      const i = at >= 0 ? at : boxes.length && e.clientY < boxes[0].top ? 0 : rows.length - 1;
      if (i >= 0) over = { path: rows[i].dataset.project!, line: e.clientY < boxes[i].top + boxes[i].height / 2 ? "before" : "after" };
      setDrag({ from, over, ghost: { left: head.left, top: e.clientY - (y0 - head.top), width: head.width } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setDrag(null);
      if (!active) return;
      // The click that follows letting go must not select; only that one
      const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
      window.addEventListener("click", swallow, { capture: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      const next = over && moved(mine, from, over.path, over.line);
      if (!next) return;
      // Shown at once; the backend's answer follows with the next state
      setProjects([...next.flatMap((q) => byPath.get(q) ?? []), ...projects.filter((q) => !q.listed)]);
      void reorderProjects(next).catch((err) => tell(String(err)));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const rowMenu = (e: React.MouseEvent, p: OverviewProject) => {
    const items: MenuItem[] = inWindow.full
      ? [
          { icon: ArrowRight, label: t("Open"), hint: t("Double-click"), run: () => open(p.path, false) },
          ...(p.label ? [{ icon: p.visible ? EyeOff : Eye, label: p.visible ? t("Hide its window") : t("Show its window"), run: () => void toggleProjectWindow(p.label!) }] : []),
        ]
      : [
          { icon: ArrowRight, label: t("Show it here"), hint: t("Double-click"), run: () => open(p.path, false) },
          { icon: AppWindow, label: t("Open in a new window"), hint: t("Ctrl+double-click"), run: () => open(p.path, true) },
        ];
    if (p.missing) {
      menu.open(e, p.name, [
        { icon: Copy, label: t("Copy path"), run: () => copyText(p.path) },
        { icon: ListX, label: t("Take off my list (nothing on disk changes)"), divider: true, run: () => void removeProject(p.path).catch((err) => tell(String(err))) },
      ]);
      return;
    }
    items.push({ icon: p.pinned ? PinOff : Pin, label: p.pinned ? t("Unpin from the bar") : t("Pin to the bar"), divider: true, run: () => void setProject(p.path, "pinned", !p.pinned) });
    if (p.listed) items.push({ icon: Shapes, label: t("Change mark…"), run: () => setPicking({ name: markName(p.path, p.name), color: p.color, mark: p.mark, paths: [p.path] }) });
    items.push({ icon: Copy, label: t("Copy path"), run: () => copyText(p.path) });
    items.push(
      p.listed
        ? { icon: ListX, label: t("Take off my list (nothing on disk changes)"), divider: true, run: () => void removeProject(p.path).catch((err) => tell(String(err))) }
        : { icon: ListPlus, label: t("Put it on my list"), divider: true, run: () => void addProject(p.path).catch((err) => tell(String(err))) },
    );
    menu.open(e, p.name, items);
  };

  const groupMenu = (e: React.MouseEvent, card: Card) => {
    const mineHere = card.items.filter((p) => p.listed);
    const allPinned = mineHere.length > 0 && mineHere.every((p) => p.pinned);
    const items: MenuItem[] = [
      { icon: collapsed.has(card.key) ? ChevronsUpDown : ChevronsDownUp, label: collapsed.has(card.key) ? t("Show the projects") : t("Fold away"), run: () => fold(card.key) },
    ];
    if (mineHere.length) {
      items.push({
        icon: allPinned ? PinOff : Pin,
        label: allPinned ? t("Unpin all from the bar") : t("Pin all to the bar"),
        divider: true,
        run: () => void Promise.all(mineHere.map((p) => setProject(p.path, "pinned", !allPinned))).catch((err) => tell(String(err))),
      });
      items.push({ icon: Shapes, label: t("Change the mark of all projects…"), run: () => setPicking({ name: card.title, color: mineHere[0].color, mark: null, paths: mineHere.map((p) => p.path) }) });
    }
    if (card.folder) items.push({ icon: FolderOpen, label: t("Open the folder"), divider: true, run: () => void openPath(card.folder!).catch((err) => tell(String(err))) });
    menu.open(e, card.title, items);
  };

  const addMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open({ ...e, clientX: r.left, clientY: r.bottom + 4, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() } as React.MouseEvent, t("Projects"), [
      { icon: FolderPlus, label: t("Add a project…"), run: () => void addOne() },
      { icon: FolderTree, label: t("All projects in a folder…"), hint: t("every folder in it"), run: () => void addAllIn() },
      { icon: FolderOpen, label: t("Open a project…"), divider: true, run: () => void openOne(inWindow) },
    ]);
  };

  const chosen = selected.map((p) => byPath.get(p)).filter((p): p is OverviewProject => !!p);

  return (
    <InWindowContext.Provider value={inWindow}>
      <div className={`relative flex min-h-0 flex-col bg-panel text-[13px] ${inWindow.full ? "h-screen" : "h-full"}`}>
        <header className="zone-tabs flex h-13 shrink-0 items-center gap-3 border-b border-line pr-2 pl-4">
          {inWindow.full && (
            // The menu beside the logo, as in the project window (user, 2026-12-04)
            <span className="-ml-1 flex items-center gap-0.5">
              <img src="/codedeck.svg" alt="" className="mx-1 size-5" />
              <AppMenu />
            </span>
          )}
          <h1 className="text-[15px] font-semibold text-slate-100">{t("Projects")}</h1>
          {listed.length > 0 && (
            <span className="text-[12px] whitespace-nowrap text-slate-500">
              {plural(listed.length, "project")}
              {groupCount > 0 && ` · ${plural(groupCount, "group")}`}
            </span>
          )}
          <label className="mx-auto flex h-8 w-full max-w-[420px] min-w-40 items-center gap-2 rounded-lg border border-line bg-base px-2.5 text-slate-500 focus-within:border-ai">
            <Search className="size-3.5 shrink-0" />
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && order.length === 1) open(order[0], e.ctrlKey || e.metaKey);
              }}
              placeholder={t("Search names and paths")}
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-600"
            />
            <kbd className="rounded border border-line px-1 font-mono text-[10px] text-slate-500">{t("Ctrl+F")}</kbd>
          </label>
          {listed.length > 1 && <SortButton count={listed.length} />}
          <button type="button" onClick={addMenu} className="flex h-8 items-center gap-1.5 rounded-md bg-brand-fill px-3 text-[12px] font-medium whitespace-nowrap text-on-accent hover:bg-brand-fill-hover">
            <Plus className="size-4" />
            {t("Add")}
            <ChevronDown className="size-3.5" />
          </button>
          {!inWindow.full && (
            <button type="button" aria-label={t("Close")} title={t("Close (Esc)")} onClick={onClose} className={iconButton}>
              <X className="size-4" />
            </button>
          )}
        </header>
        <div className="flex min-h-0 flex-1">
          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {projects.length > 0 && (
              <div className="flex h-11 shrink-0 items-center gap-1.5 border-b border-line px-4">
                <FilterChip on={filter === "all"} label={t("All")} n={listed.length} onClick={() => setFilter("all")} />
                <FilterChip on={filter === "pinned"} label={t("Pinned")} n={listed.filter((p) => p.pinned).length} onClick={() => setFilter("pinned")} />
                <FilterChip on={filter === "waiting"} label={t("Needs you")} n={waiting} onClick={() => setFilter("waiting")} tone={waiting ? "text-changed" : undefined} />
                <span className="flex-1" />
                <button type="button" title={allFolded ? t("Show all groups") : t("Fold all groups away")} onClick={foldAll} className={iconButton}>
                  {allFolded ? <ChevronsUpDown className="size-4" /> : <ChevronsDownUp className="size-4" />}
                </button>
              </div>
            )}
            <div ref={area} className="min-h-0 flex-1 overflow-y-auto p-4 pb-20 [scrollbar-gutter:stable]" onClick={(e) => e.target === e.currentTarget && setSelected([])}>
              {projects.length === 0 ? (
                <EmptyList />
              ) : cards.every((c) => c.shown.length === 0) ? (
                <p className="py-10 text-center text-slate-500">{needle ? t("No project matches “{query}”", { query: query.trim() }) : t("Nothing here right now")}</p>
              ) : (
                // Nothing here to select as text; a press that becomes a drag must not mark text on its way
                <div className="flex items-start gap-3 select-none">
                  {columnsOf(
                    cards.filter((c) => c.shown.length > 0),
                    columns,
                    (c) => (collapsed.has(c.key) && !needle ? 0 : c.shown.length),
                  ).map((column, i) => (
                    <div key={i} className="flex min-w-0 flex-1 flex-col gap-3">
                      {column.map((card) => (
                        <GroupCard
                          key={card.key}
                          card={card}
                          items={card.shown}
                          // Searching shows what it found, folded or not
                          folded={collapsed.has(card.key) && !needle}
                          now={now}
                          selected={selected}
                          drag={drag}
                          onFold={() => fold(card.key)}
                          onMenu={(e) => groupMenu(e, card)}
                          onSelect={select}
                          onOpen={open}
                          onRowMenu={rowMenu}
                          onPress={(p, e) => {
                            // Only my projects have a place in the list; the group's own folder stands first
                            if (e.button !== 0 || !p.listed || p.path === card.umbrella) return;
                            follow(p.path, card.key, e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
                          }}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {chosen.length > 1 && <Bulk chosen={chosen} onPick={setPicking} onClear={() => setSelected([])} />}
            <Told />
          </main>
          {detail ? (
            <Details project={detail} name={shortNameOf(projects, detail.path) ?? detail.name} all={projects} onPick={setPicking} onClose={() => setSelected([])} />
          ) : (
            <Summary projects={projects} cards={cards} now={now} onSelect={(path) => setSelected([path])} onOpen={(path) => open(path, false)} />
          )}
        </div>
        {drag && <DragGhost project={byPath.get(drag.from)} name={shortNameOf(projects, drag.from) ?? ""} at={drag.ghost} />}
        {menu.element}
        {picking && (
          <MarkPicker
            name={picking.name}
            color={picking.color}
            mark={picking.mark}
            onCancel={() => setPicking(null)}
            onDone={(mark) => {
              void Promise.all(picking.paths.map((path) => setProject(path, "mark", mark))).catch((e) => tell(String(e)));
              setPicking(null);
            }}
          />
        )}
      </div>
    </InWindowContext.Provider>
  );
}

function FilterChip({ on, label, n, onClick, tone }: { on: boolean; label: string; n: number; onClick: () => void; tone?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] ${on ? "border-ai bg-ai/15 text-slate-100" : "border-line text-slate-300 hover:bg-overlay-hover"}`}
    >
      {label}
      <span className={tone ?? "text-slate-500"}>{n}</span>
    </button>
  );
}

/** One group as a card: a stripe in its colour, its head with name, count, folder and what waits. */
function GroupCard(props: {
  card: Card;
  items: OverviewProject[];
  folded: boolean;
  now: number;
  selected: string[];
  drag: { from: string; over: { path: string; line: "before" | "after" } | null } | null;
  onFold: () => void;
  onMenu: (e: React.MouseEvent) => void;
  onSelect: (path: string, e: React.MouseEvent | React.KeyboardEvent) => void;
  onOpen: (path: string, newWindow: boolean) => void;
  onRowMenu: (e: React.MouseEvent, p: OverviewProject) => void;
  onPress: (p: OverviewProject, e: React.PointerEvent) => void;
}) {
  const { card, items, now } = props;
  const reports = items.map((p) => reportOf(p, now));
  const asks = reports.reduce((n, r) => n + r.asks, 0);
  const done = reports.some((r) => r.done);
  const mine = card.items.filter((p) => p.listed).map((p) => p.path);
  return (
    <section className="group/card overflow-hidden rounded-lg border border-line border-t-3 bg-card" style={{ borderTopColor: card.color }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={!props.folded}
        title={[card.about, props.folded ? t("Show the projects") : t("Fold away")].filter(Boolean).join("\n")}
        onClick={props.onFold}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), props.onFold())}
        onContextMenu={props.onMenu}
        className="flex h-10 cursor-pointer items-center gap-2 pr-1.5 pl-2 hover:bg-raised/50"
      >
        <ChevronRight className={`size-3.5 shrink-0 text-slate-500 transition-transform ${props.folded ? "" : "rotate-90"}`} />
        <span className="truncate font-semibold text-slate-100">{card.title}</span>
        <span className="text-[12px] text-slate-500">{items.length}</span>
        <Waits asks={asks} done={done} />
        <span className="flex-1" />
        {card.folder && <span className="min-w-0 truncate font-mono text-[10.5px] text-slate-500">{homeShort(card.folder)}</span>}
        <button
          type="button"
          aria-label={t("For all projects in {group}", { group: card.title })}
          title={t("For all projects in {group}", { group: card.title }) + "\n" + t("Also: right click")}
          onClick={(e) => (e.stopPropagation(), props.onMenu(e))}
          className="grid size-6 shrink-0 place-items-center rounded text-slate-500 hover:bg-overlay-hover hover:text-slate-100"
        >
          <Ellipsis className="size-4" />
        </button>
      </div>
      {!props.folded && (
        <ul>
          {items.map((p) => {
            const dragged = props.drag?.from === p.path;
            const over = props.drag?.over?.path === p.path && moved(mine, props.drag.from, p.path, props.drag.over.line) ? props.drag.over.line : null;
            return (
              <ProjectRow
                key={p.path}
                project={p}
                name={nameIn(p.name, card.group)}
                group={card.key}
                umbrella={p.path === card.umbrella}
                selected={props.selected.includes(p.path)}
                dragged={dragged}
                line={over}
                now={now}
                onSelect={props.onSelect}
                onOpen={props.onOpen}
                onMenu={props.onRowMenu}
                onPress={props.onPress}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ProjectRow(props: {
  project: OverviewProject;
  name: string;
  group: string;
  umbrella: boolean;
  selected: boolean;
  dragged: boolean;
  line: "before" | "after" | null;
  now: number;
  onSelect: (path: string, e: React.MouseEvent | React.KeyboardEvent) => void;
  onOpen: (path: string, newWindow: boolean) => void;
  onMenu: (e: React.MouseEvent, p: OverviewProject) => void;
  onPress: (p: OverviewProject, e: React.PointerEvent) => void;
}) {
  const { project: p, now } = props;
  const inWindow = useContext(InWindowContext);
  const accounts = useAccounts();
  const sessions = (p.state?.sessions ?? []).filter((s) => relevant(s, now));
  const report = reportOf(p, now);
  const state = report.asks
    ? { word: t("asks"), className: "text-changed" }
    : sessions.some((s) => s.status === "working")
      ? { word: t("working"), className: "text-ai" }
      : report.done
        ? { word: t("done"), className: "text-added" }
        : null;
  const shown = inWindow.current === p.path;
  const look = p.account ? accountLook(accounts, p.account) : null;
  return (
    <li data-project={p.listed ? p.path : undefined} data-group={props.group} className={`relative border-t border-line/40 ${props.dragged ? "opacity-35" : ""}`}>
      {props.line && <span className={`pointer-events-none absolute right-2 left-2 z-10 h-0.5 rounded-full bg-ai ${props.line === "before" ? "-top-px" : "-bottom-px"}`} />}
      <div
        role="option"
        aria-selected={props.selected}
        tabIndex={0}
        onPointerDown={(e) => props.onPress(p, e)}
        onClick={(e) => props.onSelect(p.path, e)}
        onDoubleClick={(e) => props.onOpen(p.path, e.ctrlKey || e.metaKey)}
        onAuxClick={(e) => e.button === 1 && props.onOpen(p.path, true)}
        onContextMenu={(e) => props.onMenu(e, p)}
        onKeyDown={(e) => {
          if (e.key === "Enter") props.onOpen(p.path, e.ctrlKey || e.metaKey);
          else if (e.key === " ") (e.preventDefault(), props.onSelect(p.path, e));
        }}
        title={[p.path, inWindow.full ? t("Double-click: open") : t("Double-click: show it here · Ctrl+double-click or middle click: in a new window")].join("\n")}
        className={`group/row flex h-9 cursor-default items-center gap-2 pr-1.5 pl-2.5 outline-none focus-visible:ring-1 focus-visible:ring-ai focus-visible:ring-inset ${
          props.selected ? "bg-ai/15" : shown ? "project-shown" : "hover-project"
        }`}
      >
        <ProjectMark project={p} size={22} />
        <span className={`min-w-0 truncate ${p.missing ? "text-slate-500 line-through" : shown ? "font-semibold text-brand-soft" : p.listed ? "font-medium text-slate-100" : "text-slate-400"}`}>{props.name}</span>
        {props.umbrella && (
          <span title={t("The group's folder: it holds the projects below")} className="flex shrink-0 text-slate-500">
            <Folder className="size-3.5" />
          </span>
        )}
        {p.label && p.visible && !shown && <span title={t("Its window is open")} className="size-1.5 shrink-0 rounded-full bg-slate-400" />}
        <span className="flex-1" />
        {p.missing && <span title={t("The folder no longer exists")} className="shrink-0 text-[11.5px] text-problem">{t("folder missing")}</span>}
        {state && (
          <span className={`flex shrink-0 items-center gap-1 text-[11.5px] ${state.className}`}>
            {report.asks > 0 && <Waits asks={report.asks} done={false} />}
            {!report.asks && report.done && <span className="size-2 rounded-full bg-added" />}
            {state.word === t("working") && <Loader className="size-3 animate-spin [animation-duration:2.5s]" />}
            {state.word}
          </span>
        )}
        {/* Not a setting: the configuration the last session started with, the default of the next */}
        {look && (
          <span title={t("Last started with {account}", { account: look.name })} className="flex shrink-0 opacity-80">
            <AccountMark account={look} size={14} />
          </span>
        )}
        <button
          type="button"
          aria-label={p.pinned ? t("Unpin from the bar") : t("Pin to the bar")}
          title={p.pinned ? t("Pinned to the bar · click to unpin") : t("Pin to the bar")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => (e.stopPropagation(), void setProject(p.path, "pinned", !p.pinned))}
          onDoubleClick={(e) => e.stopPropagation()}
          className={`grid size-6 shrink-0 place-items-center rounded hover:bg-overlay-hover ${p.pinned ? "text-slate-200" : "text-slate-600 opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100"}`}
        >
          <Pin className={`size-3.5 ${p.pinned ? "fill-current/25" : ""}`} />
        </button>
      </div>
    </li>
  );
}

/** What can be done with several projects at once, at the foot of the cards. */
function Bulk({ chosen, onPick, onClear }: { chosen: OverviewProject[]; onPick: (pick: { name: string; color: string; mark: OverviewProject["mark"]; paths: string[] }) => void; onClear: () => void }) {
  const mine = chosen.filter((p) => p.listed);
  const allPinned = chosen.every((p) => p.pinned);
  const plain = "flex h-7 items-center gap-1.5 rounded-md px-2.5 hover:bg-overlay-hover";
  const item = `${plain} text-slate-200`;
  const all = (run: (p: OverviewProject) => Promise<void>) => void Promise.all(chosen.map(run)).catch((e) => tell(String(e)));
  return (
    <div className="surface-overlay absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-lg p-1 text-[12px] whitespace-nowrap">
      <span className="px-2.5 font-semibold text-slate-100">{t("{n} selected", { n: chosen.length })}</span>
      <span className="mx-1 h-4 w-px bg-overlay-line" />
      <button type="button" className={item} onClick={() => all((p) => setProject(p.path, "pinned", !allPinned))}>
        {allPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
        {allPinned ? t("Unpin from the bar") : t("Pin to the bar")}
      </button>
      {mine.length > 0 && (
        <button type="button" className={item} onClick={() => onPick({ name: t("{n} projects", { n: mine.length }), color: mine[0].color, mark: null, paths: mine.map((p) => p.path) })}>
          <Shapes className="size-3.5" />
          {t("Change mark…")}
        </button>
      )}
      {mine.length > 0 && (
        <>
          <span className="mx-1 h-4 w-px bg-overlay-line" />
          <button type="button" className={`${plain} text-problem`} title={t("Nothing on disk changes")} onClick={() => (onClear(), void Promise.all(mine.map((p) => removeProject(p.path))).catch((e) => tell(String(e))))}>
            <ListX className="size-3.5" />
            {t("Take off my list")}
          </button>
        </>
      )}
      <button type="button" aria-label={t("Clear the selection (Esc)")} title={t("Clear the selection (Esc)")} className={`${plain} px-1.5 text-slate-400`} onClick={onClear}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** The side panel while no single project is chosen: what all projects come to, and what needs you. */
function Summary({ projects, cards, now, onSelect, onOpen }: { projects: OverviewProject[]; cards: Card[]; now: number; onSelect: (path: string) => void; onOpen: (path: string) => void }) {
  const accounts = useAccounts();
  const mine = projects.filter((p) => p.listed);
  const live = (p: OverviewProject) => (p.state?.sessions ?? []).filter((s) => relevant(s, now));
  const waiting = projects.filter((p) => {
    const r = reportOf(p, now);
    return r.asks > 0 || r.done;
  });
  const working = projects.filter((p) => live(p).some((s) => s.status === "working"));
  const sessions = projects.reduce((n, p) => n + live(p).length, 0);
  const plans = mine.flatMap((p) => (p.plan ? [p.plan] : []));
  const sum = (key: "tasks" | "questions" | "ideas") => plans.reduce((n, p) => n + p[key], 0);
  const byAccount = new Map<string, number>();
  for (const p of mine) if (p.account) byAccount.set(p.account, (byAccount.get(p.account) ?? 0) + 1);
  const heading = "mt-5 mb-1.5 text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase";
  const tile = (n: number, label: string) => (
    <div className="rounded-md border border-line/60 bg-base px-2.5 py-2">
      <div className="text-[18px] leading-tight font-semibold text-slate-100">{n}</div>
      <div className="text-[11px] text-slate-500">{label}</div>
    </div>
  );
  const row = (p: OverviewProject, right: React.ReactNode) => (
    <li key={p.path}>
      <button
        type="button"
        title={t("Click: its details · double click: open")}
        onClick={() => onSelect(p.path)}
        onDoubleClick={() => onOpen(p.path)}
        className="flex h-8 w-full items-center gap-2 rounded px-1.5 text-left hover-project"
      >
        <ProjectMark project={p} size={18} />
        <span className="min-w-0 flex-1 truncate text-slate-200">{shortNameOf(projects, p.path) ?? p.name}</span>
        {right}
      </button>
    </li>
  );
  return (
    <aside aria-label={t("Overview")} className="flex w-[300px] shrink-0 flex-col border-l border-line bg-base/40">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <h3 className="text-[15px] font-semibold text-slate-100">{t("Overview")}</h3>
        <p className="mt-0.5 text-[11.5px] text-slate-500">{t("Click a project for its details; a double click opens it.")}</p>
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          {tile(mine.length, t("projects"))}
          {tile(cards.filter((c) => c.group).length, t("groups"))}
          {tile(mine.filter((p) => p.pinned).length, t("pinned"))}
          {tile(projects.filter((p) => p.label && p.visible).length, t("windows open"))}
        </div>

        <h4 className={heading}>{t("Needs you")}</h4>
        {waiting.length ? (
          <ul className="-mx-1.5">
            {waiting.map((p) => {
              const r = reportOf(p, now);
              return row(
                p,
                <span className="flex shrink-0 items-center gap-1.5">
                  <Waits asks={r.asks} done={!r.asks && r.done} />
                  <span className={`text-[11px] ${r.asks ? "text-changed" : "text-added"}`}>{r.asks ? t("asks") : t("done")}</span>
                </span>,
              );
            })}
          </ul>
        ) : (
          <p className="text-[12px] text-slate-500">{t("Nothing waits for you.")}</p>
        )}

        <h4 className={heading}>{t("AI sessions")}</h4>
        <p className="text-[12px] text-slate-400">{sessions ? t("{sessions} in {projects}", { sessions: plural(sessions, "AI session"), projects: plural(projects.filter((p) => live(p).length).length, "project") }) : t("None running")}</p>
        {working.length > 0 && (
          <ul className="-mx-1.5 mt-1">
            {working.map((p) =>
              row(
                p,
                <span className="flex shrink-0 items-center gap-1 text-[11px] text-ai">
                  <Loader className="size-3 animate-spin [animation-duration:2.5s]" />
                  {t("working")}
                </span>,
              ),
            )}
          </ul>
        )}

        {plans.length > 0 && (
          <>
            <h4 className={heading}>{t("Plans")}</h4>
            <p title={t("From the projects' planning files")} className="text-[12px] text-slate-400">
              {[plural(plans.length, "project"), sum("tasks") && plural(sum("tasks"), "task"), sum("questions") && plural(sum("questions"), "open question"), sum("ideas") && plural(sum("ideas"), "idea")].filter(Boolean).join(" · ")}
            </p>
          </>
        )}

        {byAccount.size > 0 && (
          <>
            <h4 className={heading}>{t("Last started with")}</h4>
            <ul className="flex flex-col gap-1">
              {[...byAccount.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([dir, n]) => {
                  const look = accountLook(accounts, dir);
                  return (
                    <li key={dir} className="flex items-center gap-2 text-[12px] text-slate-300">
                      <AccountMark account={look} size={14} />
                      <span className="min-w-0 flex-1 truncate">{look.name}</span>
                      <span className="text-slate-500">{plural(n, "project")}</span>
                    </li>
                  );
                })}
            </ul>
          </>
        )}

        {projects.some((p) => !p.listed) && (
          <p className="mt-5 text-[11.5px] text-slate-500">{t("Not on your list, but an AI session runs there: {n}", { n: projects.filter((p) => !p.listed).length })}</p>
        )}
      </div>
    </aside>
  );
}

/** Everything about one project, beside the cards: open it, pin it, its plan and sessions. */
function Details({ project: p, name, all, onPick, onClose }: { project: OverviewProject; name: string; all: OverviewProject[]; onPick: (pick: { name: string; color: string; mark: OverviewProject["mark"]; paths: string[] }) => void; onClose: () => void }) {
  const inWindow = useContext(InWindowContext);
  const now = useNow();
  const sessions = (p.state?.sessions ?? []).filter((s) => relevant(s, now));
  const pending = usePending(p.path, p.state?.sessions ?? [], 5000);
  const plan = p.plan && planLine(p.plan);
  const button = "flex h-8 items-center justify-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-slate-200 hover:bg-overlay-hover";
  const heading = "mt-4 mb-1.5 text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase";
  return (
    <aside aria-label={t("Details")} className="flex w-[300px] shrink-0 flex-col border-l border-line bg-base/40">
      <div className="flex justify-end p-1.5 pb-0">
        <button type="button" aria-label={t("Close (Esc)")} title={t("Close (Esc)")} onClick={onClose} className="grid size-6 place-items-center rounded text-slate-500 hover:bg-overlay-hover hover:text-slate-100">
          <X className="size-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="flex flex-col items-center gap-1 border-b border-line/60 pb-3 text-center">
          <button
            type="button"
            disabled={!p.listed}
            title={p.listed ? t("Change mark…") : undefined}
            onClick={() => onPick({ name: p.name, color: p.color, mark: p.mark, paths: [p.path] })}
            className="mark-switch rounded-full"
          >
            <ProjectMark project={p} size={52} />
          </button>
          <span className="selectable mt-1 text-[16px] font-semibold text-slate-100">{name}</span>
          <span className="flex items-center gap-1 font-mono text-[11px] break-all text-slate-500">
            <span className="selectable">{homeShort(p.path)}</span>
            <button type="button" aria-label={t("Copy path")} title={t("Copy path")} onClick={() => copyText(p.path)} className="grid size-5 shrink-0 place-items-center rounded hover:bg-overlay-hover hover:text-slate-200">
              <Copy className="size-3" />
            </button>
          </span>
          {p.missing && <span className="text-[11.5px] text-problem">{t("This folder no longer exists. Take the project off your list.")}</span>}
          {!p.listed && <span className="text-[11.5px] text-slate-500">{t("An AI session runs here; the project is not on your list")}</span>}
        </div>

        <h4 className={heading}>{t("Open")}</h4>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={p.missing} onClick={() => inWindow.onOpen(p.path, false)} className="flex h-8 disabled:opacity-40 items-center justify-center gap-1.5 rounded-md bg-brand-fill px-2 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover">
            <ArrowRight className="size-3.5" />
            {inWindow.full ? t("Open") : t("Show it here")}
          </button>
          {inWindow.full ? (
            p.label ? (
              <button type="button" className={button} onClick={() => void toggleProjectWindow(p.label!)}>
                {p.visible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                {p.visible ? t("Hide window") : t("Show window")}
              </button>
            ) : (
              <span />
            )
          ) : (
            <button type="button" disabled={p.missing} className={`${button} disabled:opacity-40`} onClick={() => inWindow.onOpen(p.path, true)}>
              <AppWindow className="size-3.5" />
              {t("New window")}
            </button>
          )}
          <button type="button" disabled={p.missing} className={`${button} disabled:opacity-40`} onClick={() => void openPath(p.path).catch((e) => tell(String(e)))}>
            <FolderOpen className="size-3.5" />
            {t("Folder")}
          </button>
          <button type="button" disabled={p.missing} className={`${button} disabled:opacity-40`} onClick={() => void openTerminalIn(p.path).catch((e) => tell(String(e)))}>
            <SquareTerminal className="size-3.5" />
            {t("Terminal")}
          </button>
        </div>

        <h4 className={heading}>{t("At hand")}</h4>
        <button type="button" role="switch" aria-checked={!!p.pinned} onClick={() => void setProject(p.path, "pinned", !p.pinned)} className="flex w-full items-center justify-between gap-2 py-1 text-left">
          <span>
            <span className="block text-slate-200">{t("Pinned to the bar")}</span>
            <span className="block text-[11px] text-slate-500">{t("in every window, at the left")}</span>
          </span>
          <span className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${p.pinned ? "bg-ai" : "bg-line"}`}>
            <span className={`absolute top-0.5 size-3.5 rounded-full bg-white transition-[left] ${p.pinned ? "left-4" : "left-0.5"}`} />
          </span>
        </button>
        {!p.listed && (
          <button type="button" className={`${button} mt-2 w-full`} onClick={() => void addProject(p.path).catch((e) => tell(String(e)))}>
            <ListPlus className="size-3.5" />
            {t("Put it on my list")}
          </button>
        )}

        {plan && (
          <>
            <h4 className={heading}>{t("Plan")}</h4>
            <p title={t("From the project's planning files")} className="rounded-md border border-line/60 bg-base px-2.5 py-2 text-[12px] text-slate-300">
              {plan}
            </p>
          </>
        )}

        {(sessions.length > 0 || pending.length > 0) && (
          <>
            <h4 className={heading}>{t("AI sessions")}</h4>
            <SessionLines project={p} sessions={sessions} pending={pending} all={all} />
          </>
        )}

        {p.listed && (
          <div className="mt-5 border-t border-line/60 pt-2">
            <button type="button" onClick={() => void removeProject(p.path).catch((e) => tell(String(e)))} className="action-text flex items-center gap-2 py-1.5 text-left text-[12px] text-problem hover:text-problem!">
              <ListX className="size-3.5 shrink-0" />
              {t("Take off my list (nothing on disk changes)")}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

/** A project's sessions, as the start page listed them: the way into each, and stopping those CodeDeck started. */
function SessionLines({ project, sessions, pending, all }: { project: OverviewProject; sessions: Session[]; pending: ReturnType<typeof usePending>; all: OverviewProject[] }) {
  const accounts = useAccounts();
  const hasTerminal = (s: Session) => s.doors.some(isTerminalDoor);
  // The first way in: Desktop where the session is reachable there, else its terminal
  const defaultDoor = (s: Session) => (s.doors[0] === undefined ? null : s.doors[0] === "desktop" ? "desktop" : "terminal");
  const go = (s: Session, door: "desktop" | "terminal" | "auto") => void openSession(project.path, s.id, door).catch((e) => tell(String(e)));
  return (
    <ul className="-mx-1.5 flex flex-col">
      {pending.map((p) => (
        <li
          key={p.name}
          title={p.waits ? t("Nothing reported yet: it may ask a question, e.g. whether to trust the folder.") : t("In tmux {name}", { name: p.name })}
          className="group/s flex h-8 items-center gap-2 rounded px-1.5 text-[12px] hover-session"
        >
          <span className="flex size-4 shrink-0 items-center justify-center rounded border border-dashed border-slate-500/60 text-slate-400">
            <Loader className="size-3 animate-spin [animation-duration:2.5s]" />
          </span>
          <span className="min-w-0 flex-1 truncate text-slate-400">{p.ready ? t("Ready") : t("Starting…")}</span>
          <HoverTools show="group-hover/s:flex">
            {p.door && <Tool icon={SquareTerminal} label={t("Open it in a terminal, answer, and leave with Ctrl+B, D")} onClick={() => void pendingSession(project.path, p.name, false).catch((e) => tell(String(e)))} />}
            {p.command && <Tool icon={Copy} label={t("Copy how it was started")} says={p.command} onClick={() => copyText(p.command!)} />}
            <ToolGap />
            <Tool icon={Power} label={t("End this AI session (nothing is lost; it never began)")} onClick={() => void pendingSession(project.path, p.name, true).catch((e) => tell(String(e)))} />
          </HoverTools>
          <span className={`shrink-0 text-[11px] ${p.waits ? "text-changed" : "text-slate-400"}`}>{p.ready ? t("waits for your prompt") : p.waits ? t("may be asking") : t("starting")}</span>
        </li>
      ))}
      {sessions.map((s) => {
        const status = statusOf(s);
        const mark = markOf(s, elsewhereOf(project.path, s.home ?? s.cwd, all));
        return (
          <li
            key={s.id}
            title={[[s.account && accountLook(accounts, s.account).name, s.model].filter(Boolean).join(" · "), needsYou(s) === "asks" ? s.message : null].filter(Boolean).join("\n")}
            className="group/s flex h-8 items-center gap-2 rounded px-1.5 text-[12px] hover-session"
          >
            {defaultDoor(s) ? (
              <GoBadge
                mark={mark}
                title={hasTerminal(s) ? t("Go to it ({door}) · middle click: terminal", { door: defaultDoor(s) === "desktop" ? t("desktop app") : t("terminal") }) : t("Open in the desktop app")}
                onGo={() => go(s, "auto")}
                onTerminal={hasTerminal(s) ? () => go(s, "terminal") : undefined}
              />
            ) : (
              <SessionBadge mark={mark} />
            )}
            <span className="min-w-0 flex-1 truncate text-slate-200">{titleOf(s)}</span>
            <HoverTools show="group-hover/s:flex">
              {s.doors.includes("desktop") && <Tool icon={Monitor} label={t("Open in the desktop app")} onClick={() => go(s, "desktop")} />}
              {hasTerminal(s) && <Tool icon={SquareTerminal} label={t("Open in a terminal")} onClick={() => go(s, "terminal")} />}
              {s.actions.some((a) => a === "restart" || a === "stop") && (
                <>
                  <ToolGap />
                  {s.actions.includes("restart") && <Tool icon={RotateCcw} label={t("Restart: same conversation, fresh process")} onClick={() => void stopSession(project.path, s.id, true).catch((e) => tell(String(e)))} />}
                  {s.actions.includes("stop") && <Tool icon={Power} label={t("Stop (the conversation is kept and can be continued)")} onClick={() => void stopSession(project.path, s.id, false).catch((e) => tell(String(e)))} />}
                </>
              )}
            </HoverTools>
            <span className={`shrink-0 text-[11px] ${status.className}`}>{status.word}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The dragged project's head, hanging at the pointer. */
function DragGhost({ project, name, at }: { project: OverviewProject | undefined; name: string; at: { left: number; top: number; width: number } }) {
  if (!project) return null;
  return (
    <div style={{ left: at.left, top: at.top, width: at.width }} className="surface-overlay pointer-events-none fixed z-50 flex h-9 items-center gap-2 rounded-md pr-2 pl-2.5 shadow-lg select-none">
      <ProjectMark project={project} size={22} />
      <span className="min-w-0 truncate font-medium text-slate-100">{name}</span>
    </div>
  );
}

/** The message of what happened, for a few seconds at the foot. */
function Told() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    tellListener = (next) => {
      setText(next);
      clearTimeout(timer);
      timer = setTimeout(() => setText(null), 6000);
    };
    return () => {
      tellListener = null;
      clearTimeout(timer);
    };
  }, []);
  if (!text) return null;
  return <p className="surface-overlay absolute bottom-16 left-1/2 z-30 max-w-[80%] -translate-x-1/2 rounded-md px-3 py-1.5 text-[12px] text-slate-200">{text}</p>;
}

/** The list without projects explains itself where it is needed: what a project is, and the ways to add one. */
function EmptyList() {
  const inWindow = useContext(InWindowContext);
  const button = "flex w-full items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-left text-[12px] text-slate-200 hover:bg-overlay-hover";
  return (
    <div className="mx-auto my-6 flex max-w-md flex-col gap-2.5 rounded-lg border border-dashed border-line px-4 py-4">
      <div className="flex items-center gap-2 font-semibold text-slate-100">
        <FolderPlus className="size-4 text-brand-soft" />
        {t("No projects yet")}
      </div>
      <p className="text-[12px] text-slate-400">{t("A project is a folder you work on with a coding agent, usually a git repository. CodeDeck follows the AI sessions of every project on this list, even while its window is closed.")}</p>
      <button type="button" className={button} onClick={() => void addOne()}>
        <Plus className="size-3.5 shrink-0" />
        {t("Add a project…")}
      </button>
      <button type="button" className={button} title={t("Choose a folder: every folder in it goes on the list")} onClick={() => void addAllIn()}>
        <FolderTree className="size-3.5 shrink-0" />
        {t("All projects in a folder…")}
      </button>
      <button type="button" className={button} onClick={() => void openOne(inWindow)}>
        <FolderOpen className="size-3.5 shrink-0" />
        {t("Open a project…")}
      </button>
      <p className="text-[11px] text-slate-500">{t("Later the same is behind “Add” at the top. A double click on a project opens it.")}</p>
    </div>
  );
}

/** The menu of the start page, beside the logo: everything that needs no project, so it is there right after the
 *  start, before any project is open (user, 2026-11-21); About and the shortcuts as windows of their own. */
function AppMenu() {
  const menu = useContextMenu();
  const show = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open({ ...e, clientX: r.left, clientY: r.bottom + 4, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() } as React.MouseEvent, "CodeDeck", [
      { label: t("Settings"), run: () => void openSettings() },
      { label: t("Welcome and computer check"), run: () => void openWelcome() },
      { label: t("Keyboard shortcuts"), run: () => void openPanel("shortcuts") },
      { label: t("Manual"), divider: true, run: () => void openUrl(manualUrl()) },
      { label: t("Website"), run: () => void openUrl(HOME_URL) },
      { label: t("Copy diagnostics"), divider: true, run: () => void copyDiagnostics().then(() => tell(t("Copied"))) },
      { label: t("Report a problem…"), run: () => void reportProblem() },
      { label: t("About CodeDeck"), run: () => void openPanel("about") },
      { label: t("Quit CodeDeck"), hint: t("all windows"), divider: true, run: () => void quit() },
    ]);
  };
  return (
    <>
      <button type="button" aria-haspopup="menu" aria-label={t("CodeDeck menu")} title={t("CodeDeck menu")} onClick={show} className={iconButton}>
        <Menu className="size-4" />
      </button>
      {menu.element}
    </>
  );
}
