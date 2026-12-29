// What the views share about my projects and the sessions in them: the control room (`OverviewApp.tsx`), the
// project bar and its picker, the header and `App`. Data and rules only, nothing that draws.

import { useEffect } from "react";
import { AppWindow } from "lucide-react";
import { onOverviewChanged, overviewState, type OverviewProject, type Session } from "./backend";
import { elsewhereOf } from "./assistant";
import { needsYou, waitsForYou } from "./attention";
import type { MenuItem } from "./components/ContextMenu";
import { t } from "./i18n";
import { followMachine } from "./machine";
import { store } from "./store";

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
