import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { layoutOf, setLayout, type Layout } from "./backend";

export type Side = "files" | "right";

/** How far each column may be dragged; the deck between them keeps `DECK_MIN`. */
const LIMITS: Record<Side, { min: number; max: number }> = {
  files: { min: 200, max: 600 }, // 600: room for long paths (user, 2026-12-05); 200 minimum (user, 2026-12-06)
  right: { min: 250, max: 600 },
};
/** The three quick widths of the file list in the quick settings (user, 2026-12-06): the limits and the middle */
export const FILE_WIDTHS = [
  { id: "compact", label: "Compact", width: 200 },
  { id: "standard", label: "Standard", width: 400 },
  { id: "roomy", label: "Roomy", width: 600 },
] as const;
const DECK_MIN = 420;
/** The project bar at the left (E8): marks with a short name; the start page keeps the old width of the
 *  list (`OVERVIEW_WIDTH` in src-tauri/src/windows.rs) */
const BAR = 64;

const clamp = (side: Side, width: number) => Math.round(Math.min(LIMITS[side].max, Math.max(LIMITS[side].min, width)));

/**
 * The column widths of this project's window. They are loaded when the project changes and stored
 * per project, so the division survives a restart and every project keeps its own.
 */
export function useLayout(project: string | undefined) {
  const [layout, setState] = useState<Layout>({});
  // The callbacks below stay the same across renders (a key handler holds them); they read the project here
  const current = useRef(project);
  current.current = project;
  useEffect(() => {
    setState({});
    if (!project) return;
    let current = true;
    void layoutOf(project).then((stored) => current && setState(stored ?? {}));
    return () => {
      current = false;
    };
  }, [project]);

  const update = useCallback((change: (next: Layout) => void, store: boolean) => {
    setState((old) => {
      const next = { ...old };
      change(next);
      const project = current.current;
      if (store && project) void setLayout(project, Object.keys(next).length ? next : null);
      return next;
    });
  }, []);

  /** While dragging only the window follows; `store` writes once the hand lets go. */
  const resize = useCallback(
    (side: Side, width: number | null, store: boolean) =>
      update((next) => {
        // The file list folds no more (user, 2026-12-03): a choice stored before goes
        delete next.filesFolded;
        if (width === null) delete next[side];
        else next[side] = clamp(side, width);
      }, store),
    [update],
  );

  const track = (side: Side, fallback: string) => (layout[side] === undefined ? fallback : trackOf(side, layout[side]));
  // Always open: the user moves mostly between the session list and the files beside it
  // (docs/ENTSCHLACKEN.md 1); folding it went (user, 2026-12-03)
  const files = track("files", "minmax(240px,22%)");
  // From left to right: projects, sessions, file list, deck
  // (docs/ENTSCHLACKEN.md 1). `right` is the session list's width; the name stays, as stored layouts
  // use it. The project list has a fixed width and no line to drag
  const projects = `${BAR}px`;
  const columns = `${projects} ${track("right", "minmax(300px,25%)")} 0px ${files} 0px minmax(${DECK_MIN}px,1fr)`;
  return { columns, resize, files: layout.files };
}

/** A column's track in the grid at a width the user chose. A fixed maximum with a lower minimum: in a
 *  narrow window the columns give way before the deck does. */
export function trackOf(side: Side, width: number): string {
  return `minmax(${LIMITS[side].min}px,${clamp(side, width)}px)`;
}

/** Where a column's track stands in the grid: projects, sessions, line, files, line, deck. */
export const TRACK_INDEX: Record<Side, number> = { right: 1, files: 3 };

/** The file list's width and how to set it, for the quick settings far from the grid; missing outside a project window */
export const FilesWidthContext = createContext<{ width: number | undefined; set: (width: number) => void } | null>(null);
