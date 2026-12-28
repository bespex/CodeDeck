import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Menu,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  ListPlus,
  ListX,
  PictureInPicture2,
  Pin,
  PinOff,
  Plus,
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
  pinProjects,
  openUrl,
  openWelcome,
  toggleOverview,
  addProject,
  addProjectsIn,
  focusProject,
  onOverviewChanged,
  overviewState,
  pickFolder,
  quit,
  removeProject,
  reorderBar,
  reorderProjects,
  sessionSeen,
  setOverviewApart,
  setProject,
  showProject,
  sortProjects,
  toggleProjectWindow,
  type OverviewProject,
  type PlanLine,
  type Session,
} from "../backend";
import { elsewhereOf } from "../assistant";
import { accountLook, useAccounts } from "../accounts";
import { MarkPicker, ProjectMark as SharedMark } from "./ProjectMark";
import { needsYou, useNow, waitsForYou } from "../attention";
import { useContextMenu, type MenuItem } from "./ContextMenu";
import { plural, t } from "../i18n";
import { dropAt, followDrag, moved, type DropAt } from "../drag";
import { loadCollapsed, markName, nameIn, saveCollapsed, sectionsOf, shortNameOf, type Section } from "../groups";
import { HOME_URL, manualUrl } from "./Dialogs";
import { copyDiagnostics, reportProblem } from "./HeaderBar";
import { store } from "../store";
import { useNextWaiting } from "../nextWaiting";
import { followMachine } from "../machine";
import { DialogFrame, useEscape } from "./DialogFrame";
import { StateSign } from "./StateSign";
import { homeOf, Lanes, rowsOf, SessionPane, sessionItems, titleOf } from "./OverviewSessions";
import { BAR_HEIGHT } from "./StatusBar";
import { UsageBarOfAll } from "./UsagePanel";

// Projects and the sessions of all of them (E32, docs/PROJEKTE-UND-SESSIONS.md; until 2026-12-27 the project
// management with a card per group, T44). A board of the sessions of all projects (`OverviewSessions.tsx`), on top
// the projects that have some, to show only one's; on the left the list of all of them: the pinned ones, then the groups from the
// folders they lie in (`groups.ts`), nothing to set up; a click opens one, the right mouse button keeps the
// list. The same view is the start page (a
// window of its own while no project window is open), lies over a project (Ctrl+Shift+P, the button on top of the
// project bar), or stands apart in a window of its own beside the projects.
//
// Here too: what the project bar, its picker and the session column share about projects (`useOverview`,
// `reportOf`, …).

/** The overview stands in a window of its own beside the projects (`windows::overview_apart`). */
const apartNow = store(false);
followMachine((m) => apartNow.set(m.overviewApart === true));
export const useApart = () => apartNow.use();
export const isApart = () => apartNow.get();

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
        return label ? focusProject(label, view) : showProject(path, view);
      })
      // Standing apart it stays: that is what it was put in its own window for
      .then(() => (isApart() ? undefined : toggleOverview()))
      .catch((e) => tell(String(e))),
};

/** The menu entry for a window of its own; one that is open comes to the front (`windows::open`), so it says
 *  that. None for the project this window shows: it has its window. */
export function windowItems(p: OverviewProject, inWindow: InWindow, hint?: string): MenuItem[] {
  if (p.missing || p.path === inWindow.current) return [];
  return [{ icon: AppWindow, label: p.label ? t("Show its window") : t("Open in a new window"), hint, run: () => inWindow.onOpen(p.path, true) }];
}

/** The projects shown lately whose folder is there, newest first; with `current`, without that one (Ctrl+Tab: the one before). */
export function recentOf(projects: OverviewProject[], current: string | null): OverviewProject[] {
  return projects
    .filter((p) => p.recent !== null && !p.missing && p.path !== current)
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
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stale = false;
  const load = (force = false) => {
    if (!force && document.visibilityState === "hidden") return void (stale = true);
    stale = false;
    clearTimeout(retry);
    overviewState()
      // Asked for after each change anywhere, mostly in another project: the same list is kept when
      // nothing in it changed, so that what shows it is not drawn again for nothing
      .then((p) => {
        if (users === 0) return;
        const next = ownOnly(p);
        shared.set((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      })
      .catch((e) => {
        console.warn("overviewState failed", e);
        if (users > 0 && shared.get().length === 0) {
          retry = setTimeout(() => load(true), 1500);
        }
      });
  };
  const wake = () => {
    if (stale || shared.get().length === 0) load(true);
  };
  const shown = () => document.visibilityState === "visible" && wake();
  // Always run the initial load even if WebKitGTK still reports `hidden` while the window is being shown
  load(true);
  // Several changes in a row (a turn ends: status, files, snapshot) are asked for once
  const stop = onOverviewChanged(() => {
    clearTimeout(timer);
    timer = setTimeout(() => load(), 200);
  });
  document.addEventListener("visibilitychange", shown);
  window.addEventListener("focus", wake);
  return () => {
    clearTimeout(timer);
    clearTimeout(retry);
    stop();
    document.removeEventListener("visibilitychange", shown);
    window.removeEventListener("focus", wake);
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

/** A section of the list: its key (for folding), title and folder. */
interface Group {
  key: string;
  title: string;
  /** The folder of the group, for its menu; none for the loose projects */
  folder: string | null;
  /** A tooltip for the head */
  about?: string;
  items: OverviewProject[];
  /** Its group, for the names of its projects without the group's prefix */
  group: string | null;
  umbrella: string | null;
}

/** The key of the pinned projects' section. */
const PINNED = ":pinned";

/** A project's colour as its mark shows it: the colour chosen for the mark, else its own. */
export const colorOf = (p: OverviewProject) => p.mark?.color ?? p.color;

/** The folder a section's projects share: the group's own folder or the parent of its projects. */
function folderOf(section: Section<OverviewProject>): string | null {
  if (!section.group) return null;
  if (section.umbrella) return section.umbrella;
  const parents = section.items.map((p) => p.path.slice(0, p.path.lastIndexOf("/")));
  let common = parents[0] ?? "";
  for (const p of parents) while (common && p !== common && !p.startsWith(`${common}/`)) common = common.slice(0, common.lastIndexOf("/"));
  return common || null;
}

/** The pinned projects in the order of the bar, then the others in their groups: each project stands once. */
function groupsOf(projects: OverviewProject[]): Group[] {
  const pinned = projects.filter((p) => p.pinned).sort((a, b) => (a.barPlace ?? 1e6) - (b.barPlace ?? 1e6));
  const sections = sectionsOf(projects).map((s): Group => {
    const items = s.items.filter((p) => !p.pinned);
    if (s.group) return { key: s.group, title: s.group, folder: folderOf(s), items, group: s.group, umbrella: s.umbrella };
    return (s.items[0]?.listed ?? true)
      ? { key: ":loose", title: t("Without a group"), folder: null, about: t("Projects whose folder holds no other project of your list"), items, group: null, umbrella: null }
      : { key: ":others", title: t("Not on your list"), folder: null, about: t("Not on your list; it shows here while its window is open"), items, group: null, umbrella: null };
  });
  return [{ key: PINNED, title: t("Pinned"), folder: null, about: t("In the project bar of every window, in this order"), items: pinned, group: null, umbrella: null }, ...sections].filter((g) => g.items.length > 0);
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

// ── The view ──────────────────────────────────────────────────────────────────

const iconButton = "grid size-8 place-items-center rounded-md text-slate-400 hover:bg-overlay-hover hover:text-slate-100";
/** Wide enough for the list of projects beside the lanes and an open answer. */
const WIDE = matchMedia("(min-width: 1200px)");
function useWide(): boolean {
  const [wide, setWide] = useState(WIDE.matches);
  useEffect(() => {
    const follow = () => setWide(WIDE.matches);
    WIDE.addEventListener("change", follow);
    return () => WIDE.removeEventListener("change", follow);
  }, []);
  return wide;
}

const headButton = "action-text flex h-7 shrink-0 items-center gap-1.5 text-slate-200";
const key = "rounded border border-line px-1 font-mono text-[10px] text-slate-500";
const chip = (on: boolean) => `flex h-7 max-w-[200px] items-center gap-1.5 rounded-full border px-3 ${on ? "border-slate-200 bg-slate-200 font-semibold text-slate-950" : "border-line bg-panel text-slate-300 hover:bg-raised"}`;

/** Shown for so long, a finished session counts as read once one goes on from it (as what is new in the workbench). */
const READ_MS = 2000;

/**
 * Projects and sessions (E32, docs/PROJEKTE-UND-SESSIONS.md): the board of the sessions of all projects, the
 * chosen one beside it, the list of projects on the left. `onClose`: it lies over a project window (Escape
 * goes back to the project); without, it is a window of its own, the start page or apart beside the projects. It
 * is no place to work in: what a session did is judged in its project, one click away.
 */
export default function OverviewApp({ inWindow = START_PAGE, onClose }: { inWindow?: InWindow; onClose?: () => void }) {
  const [projects, setProjects] = useOverview();
  const now = useNow();
  const apart = useApart();
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  // Several projects picked with Ctrl or Shift, in the order they were picked: for `Bulk`
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const [picking, setPicking] = useState<{ name: string; color: string; mark: OverviewProject["mark"]; paths: string[] } | null>(null);
  const [sorting, setSorting] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const menu = useContextMenu();

  // As the backend names the window (tray.rs), in case the web view's title shows through
  useEffect(() => void (inWindow.full && (document.title = t("CodeDeck – Overview"))), [inWindow.full]);

  const needle = query.trim().toLowerCase();
  // The groups come from all projects, so that searching does not regroup them; then each is filtered
  const groups = useMemo(() => {
    const found = (p: OverviewProject) => !needle || p.name.toLowerCase().includes(needle) || p.path.toLowerCase().includes(needle);
    return groupsOf(projects).map((g) => ({ ...g, shown: g.items.filter(found) }));
  }, [projects, needle]);
  // Searching shows what it found, folded or not
  const isFolded = (key: string) => collapsed.has(key) && !needle;
  const order = groups.flatMap((g) => (isFolded(g.key) ? [] : g.shown)).map((p) => p.path);
  const byPath = useMemo(() => new Map(projects.map((p) => [p.path, p])), [projects]);
  const listed = projects.filter((p) => p.listed);

  const rows = useMemo(() => rowsOf(projects, now), [projects, now]);
  // Only one project's, chosen on top; gone with its last session
  const [only, setOnly] = useState<string | null>(null);
  const withSessions = useMemo(() => {
    const some = new Set(rows.map((r) => r.project.path));
    return groupsOf(projects).flatMap((g) => g.items).filter((p) => some.has(p.path));
  }, [rows, projects]);
  // The usage is the accounts', the same in the state of every project; the sessions are those of all of them,
  // to tell which of an account's groups of models are in use
  const usage = useMemo(() => {
    const state = projects.find((p) => p.state)?.state;
    return state ? { ...state, sessions: rows.map((r) => r.session) } : null;
  }, [projects, rows]);
  const filter = only && withSessions.some((p) => p.path === only) ? only : null;
  // As the board tells them apart: how many ask, and how many finished turns are not read yet
  const waiting = (path?: string) => {
    const waits = rows.filter((r) => r.waits && (!path || r.project.path === path));
    const asks = waits.filter((r) => r.place === "asks").length;
    return { asks, done: waits.length - asks };
  };

  // None at first: the board alone. It stays the one shown when another gets more urgent: one may be writing to it
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen = rows.find((r) => r.session.id === chosenId);
  const shownId = chosen?.session.id ?? null;
  const shownAt = useRef(0);
  useEffect(() => void (shownAt.current = Date.now()), [shownId]);
  // Chosen with Ctrl+. or from the keyboard one goes on to answer it: the keyboard goes into its field
  const [write, setWrite] = useState(false);
  const choose = (id: string | null, answer = false) => {
    // Going on from a finished one: it was read, and waits no longer. Not one that only stood there for a moment
    const s = chosen?.session;
    if (s && s.id !== id && needsYou(s) === "done" && !s.seen && Date.now() - shownAt.current >= READ_MS) void sessionSeen(s.id).catch((e) => tell(String(e)));
    setChosenId(id);
    setWrite(answer);
  };
  const next = useNextWaiting(() => rowsOf(projects, Date.now()), shownId, (row) => {
    if (row.project.path !== filter) setOnly(null);
    setListOpen(false);
    choose(row.session.id, true);
  });
  const show = (path: string | null) => {
    setOnly(path);
    if (path && chosen && chosen.project.path !== path) choose(null);
  };

  // The list of projects stands on the left (user, 2026-12-27: behind a button it was not noticed). Only where
  // the window is too narrow for it beside the lanes it slides in over them
  const [listOpen, setListOpen] = useState(false);
  const wide = useWide();
  const docked = projects.length > 0 && (wide || rows.length === 0);
  useEffect(() => void (docked && setListOpen(false)), [docked, listOpen]);
  const closeList = () => {
    setListOpen(false);
    setQuery("");
    setSelected([]);
  };
  useEffect(() => void (listOpen && search.current?.focus()), [listOpen]);

  // A project gone from the list is no longer selected
  useEffect(() => setSelected((old) => (old.every((p) => byPath.has(p)) ? old : old.filter((p) => byPath.has(p)))), [byPath]);

  const foldTo = (next: Set<string>) => {
    saveCollapsed(next);
    setCollapsed(next);
  };
  const fold = (key: string) => {
    const next = new Set(collapsed);
    if (!next.delete(key)) next.add(key);
    foldTo(next);
  };
  const allFolded = groups.length > 0 && groups.every((g) => collapsed.has(g.key));

  const open = (path: string, newWindow: boolean, view?: string) => {
    const p = byPath.get(path);
    if (!p || p.missing) return;
    closeList();
    // One that has a window of its own is not shown in this one as well: its window comes to the front
    inWindow.onOpen(path, newWindow || (!inWindow.full && !!p.label && path !== inWindow.current), view);
  };
  // A double click on a session opens it in its project. The first click already moves the cards and slides in the
  // answer, so the second one may meet another card or a button there: what counts is the card the first one met
  const firstClick = useRef<{ id: string; x: number; y: number; at: number } | null>(null);
  const secondClick = (e: React.MouseEvent) => {
    const first = firstClick.current;
    firstClick.current = null;
    // From the keyboard: no click of the mouse
    if (e.detail === 0) return;
    if (first && e.timeStamp - first.at < 500 && Math.hypot(e.clientX - first.x, e.clientY - first.y) < 8) {
      e.preventDefault();
      e.stopPropagation();
      const row = rows.find((r) => r.session.id === first.id);
      if (row) open(row.project.path, false, homeOf(row.session));
      return;
    }
    const on = e.target as HTMLElement;
    const id = on.closest<HTMLElement>("[data-card]")?.dataset.card;
    // Its answers are no part of it: allowing twice in a hurry opens nothing
    if (id && !on.closest("button:not([data-overview-session])")) firstClick.current = { id, x: e.clientX, y: e.clientY, at: e.timeStamp };
  };
  const press = (path: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    if (e.shiftKey && anchor.current) {
      const [a, b] = [order.indexOf(anchor.current), order.indexOf(path)].sort((x, y) => x - y);
      if (a >= 0) return setSelected((old) => [...new Set([...old, ...order.slice(a, b + 1)])]);
    }
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      anchor.current = path;
      return setSelected((old) => (old.includes(path) ? old.filter((p) => p !== path) : [...old, path]));
    }
    setSelected([]);
    open(path, false);
  };

  // The keyboard goes back to the card one came from
  const closePane = () => {
    const id = shownId;
    choose(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-overview-session="${CSS.escape(id ?? "")}"]`)?.focus({ preventScroll: true }));
  };
  // Escape steps back one thing at a time: the search, the selection, the list, the session, then to the project underneath
  useEscape(() => {
    if (query) setQuery("");
    else if (selected.length) setSelected([]);
    else if (listOpen) closeList();
    else if (chosen) closePane();
    else onClose?.();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("[role=dialog][aria-modal]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setListOpen(true);
        search.current?.focus();
        search.current?.select();
      } else if (e.key === "ArrowDown" && (document.activeElement === document.body || document.activeElement?.getAttribute("role") === "dialog")) {
        // From nowhere the arrow keys go to the first card
        e.preventDefault();
        document.querySelector<HTMLElement>("[data-overview-session]")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Dragging a project within its group: which one, where it would land, its ghost at the pointer. The pinned
  // ones stand in the order of the project bar, so dragging them orders the bar
  const [drag, setDrag] = useState<{ from: string; group: string; over: DropAt | null; ghost: { left: number; top: number; width: number } } | null>(null);
  const placesIn = (group: string) => (group === PINNED ? groups.find((g) => g.key === PINNED)!.items : listed).map((p) => p.path);
  const follow = (from: string, group: string, e: React.PointerEvent) => {
    let over: DropAt | null = null;
    const head = e.currentTarget.getBoundingClientRect();
    const y0 = e.clientY;
    followDrag(
      e.clientX,
      y0,
      (m) => {
        // The row of its group under the pointer
        over = dropAt([...document.querySelectorAll<HTMLElement>(`li[data-project][data-group="${CSS.escape(group)}"]`)], m.clientY) ?? over;
        setDrag({ from, group, over, ghost: { left: head.left, top: m.clientY - (y0 - head.top), width: head.width } });
      },
      (dragged) => {
        setDrag(null);
        const next = dragged && over && moved(placesIn(group), from, over.path, over.line);
        if (!next) return;
        // Shown at once; the backend's answer follows with the next state
        if (group === PINNED) {
          setProjects(projects.map((p) => (p.pinned ? { ...p, barPlace: next.indexOf(p.path) } : p)));
          void reorderBar(next).catch((err) => tell(String(err)));
        } else {
          setProjects([...next.flatMap((q) => byPath.get(q) ?? []), ...projects.filter((q) => !q.listed)]);
          void reorderProjects(next).catch((err) => tell(String(err)));
        }
      },
    );
  };

  const rowMenu = (e: React.MouseEvent, p: OverviewProject) => {
    const off: MenuItem = { icon: ListX, label: t("Take off my list (nothing on disk changes)"), divider: true, run: () => void removeProject(p.path).catch((err) => tell(String(err))) };
    if (p.missing) return menu.open(e, p.name, [{ icon: Copy, label: t("Copy path"), run: () => copyText(p.path) }, off]);
    menu.open(e, p.name, [
      { icon: ArrowRight, label: t("Open"), run: () => open(p.path, false) },
      ...(!inWindow.full
        ? windowItems(p, inWindow, t("Middle click"))
        : p.label
          ? [{ icon: p.visible ? EyeOff : Eye, label: p.visible ? t("Hide its window") : t("Show its window"), run: () => void toggleProjectWindow(p.label!) }]
          : []),
      { icon: FolderOpen, label: t("Open the folder"), divider: true, run: () => void openPath(p.path).catch((err) => tell(String(err))) },
      { icon: SquareTerminal, label: t("Terminal in the folder"), run: () => void openTerminalIn(p.path).catch((err) => tell(String(err))) },
      { icon: Copy, label: t("Copy path"), run: () => copyText(p.path) },
      { icon: p.pinned ? PinOff : Pin, label: p.pinned ? t("Unpin from the bar") : t("Pin to the bar"), divider: true, run: () => void setProject(p.path, "pinned", !p.pinned) },
      ...(p.listed ? [{ icon: Shapes, label: t("Change mark…"), run: () => setPicking({ name: markName(p.path, p.name), color: p.color, mark: p.mark, paths: [p.path] }) }] : []),
      p.listed ? off : { icon: ListPlus, label: t("Put it on my list"), divider: true, run: () => void addProject(p.path).catch((err) => tell(String(err))) },
    ]);
  };

  const groupMenu = (e: React.MouseEvent, group: Group) => {
    const mineHere = group.items.filter((p) => p.listed);
    const allPinned = mineHere.length > 0 && mineHere.every((p) => p.pinned);
    const items: MenuItem[] = [
      { icon: collapsed.has(group.key) ? ChevronsUpDown : ChevronsDownUp, label: collapsed.has(group.key) ? t("Show the projects") : t("Fold away"), run: () => fold(group.key) },
      { label: allFolded ? t("Show all groups") : t("Fold all groups away"), run: () => foldTo(allFolded ? new Set() : new Set(groups.map((g) => g.key))) },
    ];
    if (mineHere.length) {
      items.push({
        icon: allPinned ? PinOff : Pin,
        label: allPinned ? t("Unpin all from the bar") : t("Pin all to the bar"),
        divider: true,
        run: () => void pinProjects(mineHere.map((p) => p.path), !allPinned).catch((err) => tell(String(err))),
      });
      items.push({ icon: Shapes, label: t("Change the mark of all projects…"), run: () => setPicking({ name: group.title, color: mineHere[0].color, mark: null, paths: mineHere.map((p) => p.path) }) });
    }
    if (group.folder) items.push({ icon: FolderOpen, label: t("Open the folder"), divider: true, run: () => void openPath(group.folder!).catch((err) => tell(String(err))) });
    menu.open(e, group.title, items);
  };

  const addMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open({ ...e, clientX: r.left, clientY: r.bottom + 4, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() } as React.MouseEvent, t("Projects"), [
      { icon: FolderPlus, label: t("Add a project…"), run: () => void addOne() },
      { icon: FolderTree, label: t("All projects in a folder…"), hint: t("every folder in it"), run: () => void addAllIn() },
      { icon: FolderOpen, label: t("Open a project…"), run: () => void openOne(inWindow) },
      ...(listed.length > 1 ? [{ icon: ArrowDownAZ, label: t("Sort all projects by name…"), divider: true, run: () => setSorting(true) }] : []),
    ]);
  };

  const picked = selected.map((p) => byPath.get(p)).filter((p): p is OverviewProject => !!p);
  const under = !inWindow.full && inWindow.current ? byPath.get(inWindow.current) : undefined;

  const addButton = (
    <button type="button" aria-haspopup="menu" aria-label={t("Add projects, sort")} title={t("Add projects, sort")} onClick={addMenu} className={iconButton}>
      <Plus className="size-4" />
    </button>
  );
  const all = waiting();
  const n = all.asks + all.done;
  const list = (
    <section
      aria-label={t("Projects")}
      className={`flex min-h-0 max-w-[85%] shrink-0 flex-col border-r border-line bg-panel ${docked ? "w-[270px]" : "list-in w-[340px] absolute inset-y-0 left-0 z-20 shadow-2xl"}`}
    >
      <header className="zone-tabs flex h-11 shrink-0 items-center gap-0.5 border-b border-line pr-1.5 pl-3">
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-slate-100">
          {t("Projects")}
          <span className="pl-2 text-[12px] font-normal text-slate-500">{projects.length}</span>
        </h2>
        {addButton}
        {!docked && (
          <button type="button" aria-label={t("Close")} title={t("Close (Esc)")} onClick={closeList} className={iconButton}>
            <X className="size-4" />
          </button>
        )}
      </header>
        <label className="mx-2 mt-2 flex h-8 shrink-0 items-center gap-2 rounded-lg border border-line bg-base px-2.5 text-slate-500 focus-within:border-ai">
          <Search className="size-3.5 shrink-0" />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && order.length > 0 && needle && open(order[0], e.ctrlKey || e.metaKey)}
            placeholder={t("Search projects")}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-600"
          />
          <kbd className="rounded border border-line px-1 font-mono text-[10px] text-slate-500 max-[1000px]:hidden">{t("Ctrl+F")}</kbd>
        </label>
        {/* Nothing here to select as text; a press that becomes a drag must not mark text on its way */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 select-none">
          {projects.length === 0 ? (
            <EmptyList inWindow={inWindow} />
          ) : needle && order.length === 0 ? (
            <p className="py-8 text-center text-slate-500">{t("No project matches “{query}”", { query: query.trim() })}</p>
          ) : (
            groups
              .filter((g) => g.shown.length > 0)
              .map((g) => (
                <section key={g.key} aria-label={g.title}>
                  <GroupHead group={g} count={g.shown.length} folded={isFolded(g.key)} now={now} onFold={() => fold(g.key)} onMenu={(e) => groupMenu(e, g)} />
                  {!isFolded(g.key) && (
                    <ul>
                      {g.shown.map((p) => (
                        <ProjectRow
                          key={p.path}
                          project={p}
                          name={g.key === PINNED ? (shortNameOf(projects, p.path) ?? p.name) : nameIn(p.name, g.group)}
                          group={g.key}
                          umbrella={p.path === g.umbrella}
                          shown={p.path === inWindow.current}
                          selected={selected.includes(p.path)}
                          dragged={drag?.from === p.path}
                          line={drag?.over?.path === p.path && moved(placesIn(drag.group), drag.from, p.path, drag.over.line) ? drag.over.line : null}
                          now={now}
                          onPress={(e) => press(p.path, e)}
                          onNewWindow={() => open(p.path, true)}
                          onMenu={(e) => rowMenu(e, p)}
                          // Only my projects have a place in the list; the group's own folder stands first
                          onDrag={!p.listed || p.path === g.umbrella ? undefined : (e) => follow(p.path, g.key, e)}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              ))
          )}
        </div>
      <footer className={`flex ${BAR_HEIGHT} shrink-0 items-center border-t border-line px-3 text-[11.5px] text-slate-500`}>
        <span className="truncate">{apart ? t("Projects open beside this window") : t("Click: open · right click: more")}</span>
      </footer>
    </section>
  );

  return (
    <div className={`relative flex min-h-0 flex-col overflow-hidden bg-base text-[13px] ${inWindow.full ? "board-lit-window h-screen" : "h-full"}`}>
      <header className="flex h-12 shrink-0 items-center gap-1.5 pr-3 pl-4">
        {inWindow.full && (
          // The menu beside the logo, as in the project window (user, 2026-12-04)
          <span className="-ml-1.5 flex items-center">
            <img src="/codedeck.svg" alt="" className="mx-1 size-5" />
            <AppMenu />
          </span>
        )}
        <h1 className="shrink-0 text-[19px] font-bold tracking-tight text-slate-50">{t("All projects")}</h1>
        {rows.length > 0 && (
          <span className="flex min-w-0 gap-3 truncate pl-2">
            {all.asks > 0 && <span className="text-changed">{t("{n} asking", { n: all.asks })}</span>}
            {all.done > 0 && <span className="text-added">{t("{n} done, not read", { n: all.done })}</span>}
            {n === 0 && <span className="text-slate-500">{t("Nothing waits for you.")}</span>}
          </span>
        )}
        <span className="flex-1" />
        {n > 0 && (
          <button type="button" onClick={next} title={t("Next session that waits for you, of any project")} className={headButton}>
            <span className="max-[900px]:hidden">{t("Next one waiting")}</span>
            <kbd className={key}>{t("Ctrl+.")}</kbd>
          </button>
        )}
        <button
          type="button"
          aria-pressed={apart}
          aria-label={t("In a window of its own")}
          title={apart ? t("It stands in a window of its own, projects open beside it.\nClick: over the project again") : t("In a window of its own: it stays, projects open beside it")}
          onClick={() => (apart || onClose?.(), void setOverviewApart(!apart).catch((e) => tell(String(e))))}
          className={apart ? "grid size-8 shrink-0 place-items-center rounded-md bg-ai/20 text-ai hover:bg-ai/30" : `${iconButton} shrink-0`}
        >
          <PictureInPicture2 className="size-4" />
        </button>
        {under && (
          <button type="button" onClick={onClose} title={t("Back to the project, as you left it")} className={`${headButton} min-w-0`}>
            <ArrowLeft className="size-3.5 shrink-0" />
            <span className="truncate">{shortNameOf(projects, under.path) ?? under.name}</span>
            <kbd className={key}>{t("Esc")}</kbd>
          </button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 border-t border-line">
        {docked && list}
        <div className="flex min-w-0 flex-1 flex-col">
          {(withSessions.length > 0 || !docked) && projects.length > 0 && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
              {withSessions.length > 0 && (
                <div role="group" aria-label={t("Show the sessions of")} className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <button type="button" aria-pressed={!filter} onClick={() => show(null)} className={chip(!filter)}>
                    {t("All")}
                  </button>
                  {withSessions.map((p) => (
                    <button
                      key={p.path}
                      type="button"
                      aria-pressed={p.path === filter}
                      title={`${p.path}\n${t("Click: only its sessions · double click: open")}`}
                      onClick={() => show(p.path === filter ? null : p.path)}
                      onDoubleClick={() => open(p.path, false)}
                      onAuxClick={(e) => e.button === 1 && open(p.path, true)}
                      onContextMenu={(e) => rowMenu(e, p)}
                      className={chip(p.path === filter)}
                    >
                      <span className="size-2 shrink-0 rounded-xs" style={{ background: colorOf(p) }} />
                      <span className="truncate">{shortNameOf(projects, p.path) ?? p.name}</span>
                      <Waits asks={waiting(p.path).asks} done={waiting(p.path).done > 0} />
                    </button>
                  ))}
                  {filter && (
                    <button type="button" onClick={() => open(filter, false)} className={headButton}>
                      {t("Open the project")}
                      <ArrowRight className="size-3.5" />
                    </button>
                  )}
                </div>
              )}
              <span className="flex-1" />
              {projects.length > 0 && !docked && (
                <span className="flex shrink-0 items-center">
                  <button type="button" aria-expanded={listOpen} onClick={() => setListOpen(true)} title={t("Search, open, pin and sort your projects · Ctrl+F")} className={headButton}>
                    <FolderOpen className="size-3.5" />
                    {t("All {n} projects…", { n: projects.length })}
                  </button>
                  {addButton}
                </span>
              )}
            </div>
          )}
          <div className="relative flex min-h-0 flex-1" onClickCapture={secondClick}>
            {projects.length === 0 ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <EmptyList inWindow={inWindow} />
              </div>
            ) : rows.length === 0 ? (
              <section className="grid min-w-0 flex-1 place-content-center gap-1 p-6 text-center">
                <p className="text-[15px] font-semibold text-slate-100">{t("No session is running")}</p>
                <p className="text-[12.5px] text-slate-400">{t("Open a project to start one there.")}</p>
              </section>
            ) : (
              <Lanes
                rows={filter ? rows.filter((r) => r.project.path === filter) : rows}
                projects={projects}
                now={now}
                chosen={shownId}
                onChoose={(id, answer) => (id === shownId ? closePane() : choose(id, answer))}
                onMenu={(e, row) => menu.open(e, titleOf(row.session), [{ icon: ArrowRight, label: t("Open in the project"), run: () => open(row.project.path, false, homeOf(row.session)) }, ...sessionItems(row, tell)])}
              >
                {chosen && <SessionPane row={chosen} name={shortNameOf(projects, chosen.project.path) ?? chosen.project.name} now={now} write={write} onOpen={(view) => open(chosen.project.path, false, view)} onClose={closePane} onError={tell} />}
              </Lanes>
            )}
          </div>
          {/* In line with the foot of the list of projects */}
          {usage && <UsageBarOfAll assistant={usage} className="min-h-9" />}
        </div>
      </div>
      {listOpen && !docked && (
        <>
          <div className="absolute inset-0 z-20 bg-black/45" onMouseDown={closeList} />
          {list}
        </>
      )}
      {picked.length > 0 && <Bulk chosen={picked} onPick={setPicking} onClear={() => setSelected([])} />}
      <Told />
      {drag && <DragGhost project={byPath.get(drag.from)} name={shortNameOf(projects, drag.from) ?? ""} at={drag.ghost} />}
      {menu.element}
      {sorting && <SortDialog count={listed.length} onClose={() => setSorting(false)} />}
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
  );
}

/**
 * "Sort by name" asks first: it replaces the order of every group, and the order dragged by hand
 * cannot be had back (user, 2026-12-04).
 */
function SortDialog({ count, onClose }: { count: number; onClose: () => void }) {
  return (
    <DialogFrame label={t("Sort by name")} onClose={onClose} className="w-80 p-4">
      <p className="font-medium text-slate-100">{t("Sort all {projects} by name?", { projects: plural(count, "project") })}</p>
      <p className="mt-1 text-[12px] text-slate-400">{t("Every group gets the order A to Z. The order you set by dragging is lost and cannot be restored.")}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-7 rounded-md px-2.5 text-[12px] text-slate-300 hover:bg-overlay-hover">
          {t("Cancel")}
        </button>
        {/* Not the default: Enter must not sort by accident */}
        <button type="button" onClick={() => (onClose(), void sortProjects().catch((e) => tell(String(e))))} className="h-7 rounded-md bg-brand-fill px-2.5 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover">
          {t("Sort")}
        </button>
      </div>
    </DialogFrame>
  );
}

/** A group's head: a click folds it; folded, it says what waits inside. */
function GroupHead({ group, count, folded, now, onFold, onMenu }: { group: Group; count: number; folded: boolean; now: number; onFold: () => void; onMenu: (e: React.MouseEvent) => void }) {
  const reports = folded ? group.items.map((p) => reportOf(p, now)) : [];
  return (
    <button
      type="button"
      aria-expanded={!folded}
      title={[group.about, group.folder && homeShort(group.folder), t("Right click: for all projects in {group}", { group: group.title })].filter(Boolean).join("\n")}
      onClick={onFold}
      onContextMenu={onMenu}
      className="mt-2 flex h-7 w-full items-center gap-1.5 rounded px-1 text-left text-[11.5px] font-semibold text-slate-400 hover:text-slate-200"
    >
      <ChevronRight className={`size-3.5 shrink-0 text-slate-500 transition-transform ${folded ? "" : "rotate-90"}`} />
      <span className="truncate">{group.title}</span>
      <span className="font-normal text-slate-500">{count}</span>
      <Waits asks={reports.reduce((n, r) => n + r.asks, 0)} done={reports.some((r) => r.done)} />
    </button>
  );
}

function ProjectRow(props: {
  project: OverviewProject;
  name: string;
  group: string;
  umbrella: boolean;
  /** The project this window shows underneath */
  shown: boolean;
  selected: boolean;
  dragged: boolean;
  line: "before" | "after" | null;
  now: number;
  onPress: (e: React.MouseEvent) => void;
  onNewWindow: () => void;
  onMenu: (e: React.MouseEvent) => void;
  onDrag?: (e: React.PointerEvent) => void;
}) {
  const { project: p, now, shown } = props;
  const accounts = useAccounts();
  const report = reportOf(p, now);
  const works = (p.state?.sessions ?? []).some((s) => relevant(s, now) && s.status === "working");
  const plan = p.plan && planLine(p.plan);
  // What the details beside the cards said, for whoever wants to know
  const about = [p.path, plan && t("Plan: {plan}", { plan }), p.account && t("Last started with {account}", { account: accountLook(accounts, p.account).name }), p.missing && t("The folder no longer exists")];
  return (
    <li data-project={props.onDrag ? p.path : undefined} data-group={props.group} className={`relative ${props.dragged ? "opacity-35" : ""}`}>
      {props.line && <span className={`pointer-events-none absolute right-1 left-1 z-10 h-0.5 rounded-full bg-ai ${props.line === "before" ? "-top-px" : "-bottom-px"}`} />}
      <button
        type="button"
        aria-pressed={props.selected || undefined}
        title={about.filter(Boolean).join("\n")}
        onPointerDown={(e) => e.button === 0 && props.onDrag?.(e)}
        // A folder that is gone cannot be shown: its menu says what is left to do
        onClick={(e) => (p.missing && !e.ctrlKey && !e.shiftKey ? props.onMenu(e) : props.onPress(e))}
        onAuxClick={(e) => e.button === 1 && props.onNewWindow()}
        onContextMenu={props.onMenu}
        className={`group/row flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ai focus-visible:ring-inset ${props.selected ? "bg-ai/15" : shown ? "project-shown" : "hover-project"}`}
      >
        <ProjectMark project={p} size={20} />
        <span className={`min-w-0 truncate ${p.missing ? "text-slate-500 line-through" : shown ? "font-semibold text-brand-soft" : p.listed ? "text-slate-100" : "text-slate-400"}`}>{props.name}</span>
        {props.umbrella && (
          <span title={t("The group's folder: it holds the projects below")} className="flex shrink-0 text-slate-500">
            <Folder className="size-3.5" />
          </span>
        )}
        {p.label && p.visible && !shown && <span title={t("Its window is open")} className="size-1.5 shrink-0 rounded-full bg-slate-400" />}
        <span className="flex-1" />
        {p.missing ? (
          <span className="shrink-0 text-[11.5px] text-problem">{t("folder missing")}</span>
        ) : (
          <>
            <span className="flex shrink-0 items-center gap-1 group-hover/row:hidden group-focus-visible/row:hidden">
              <Waits asks={report.asks} done={!report.asks && report.done} />
              {!report.asks && !report.done && works && <span title={t("working")} className="flex">
                  <StateSign state="working" />
                </span>}
            </span>
            <span className="hidden shrink-0 items-center gap-1 text-[12px] text-brand-soft group-hover/row:flex group-focus-visible/row:flex">
              {t("Open")}
              <ArrowRight className="size-3.5" />
            </span>
          </>
        )}
      </button>
    </li>
  );
}

/** What can be done with several projects at once, at the foot of the cards. */
function Bulk({ chosen, onPick, onClear }: { chosen: OverviewProject[]; onPick: (pick: { name: string; color: string; mark: OverviewProject["mark"]; paths: string[] }) => void; onClear: () => void }) {
  const mine = chosen.filter((p) => p.listed);
  const allPinned = chosen.every((p) => p.pinned);
  const plain = "flex h-7 items-center gap-1.5 rounded-md px-2.5 hover:bg-overlay-hover";
  const item = `${plain} text-slate-200`;
  return (
    <div className="surface-overlay absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-lg p-1 text-[12px] whitespace-nowrap">
      <span className="px-2.5 font-semibold text-slate-100">{t("{n} selected", { n: chosen.length })}</span>
      <span className="mx-1 h-4 w-px bg-overlay-line" />
      <button type="button" className={item} onClick={() => void pinProjects(chosen.map((p) => p.path), !allPinned).catch((e) => tell(String(e)))}>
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
function EmptyList({ inWindow }: { inWindow: InWindow }) {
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
      <p className="text-[11px] text-slate-500">{t("Later the same is behind + at the top. A click on a project opens it.")}</p>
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
