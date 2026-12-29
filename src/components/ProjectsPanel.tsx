import type { ProjectInfo } from "../backend";
import { drawn } from "../perf";
import { Overlay } from "./Overlay";
import { useOverview, type InWindow } from "../projects";
import OverviewApp from "./OverviewApp";
import { homeOf, rowsOf, type Row } from "./OverviewSessions";
import { useNextWaiting } from "../nextWaiting";
import { useShownSession } from "../talk";
import { memo, useEffect, useRef, useState } from "react";
import { ProjectBar } from "./ProjectBar";
import { AppMenu } from "./HeaderBar";
import { checkup } from "../backend";
import { missingNames } from "./Welcome";
import { usePlatform } from "../platform";
import { t } from "../i18n";

interface Props {
  project: ProjectInfo | null;
  /** Shows a project in this window or a new one (App's `open`) */
  onOpen: InWindow["onOpen"];
  /** The whole project list is unfolded over the window ("Manage projects…") */
  managing: boolean;
  onManage: (open: boolean) => void;
}

/**
 * The left column of a project window (E8, docs/ENTSCHLACKEN.md 2): the logo, which opens the
 * CodeDeck menu, then the project bar (`ProjectBar`): the tile of the control room (the overview), what the
 * bar holds, the projects, and the settings at its foot (user, 2026-12-29). The overview (E32)
 * lies over the window; the button, "Manage projects…" in the picker and Ctrl+L open it.
 */
export const ProjectsPanel = memo(function ProjectsPanel({ project, onOpen, managing, onManage }: Props) {
  drawn("Projects");
  // Choosing a project closes the list it was chosen in
  const inWindow: InWindow = { current: project?.path ?? null, onOpen: (path, newWindow, view) => (onManage(false), onOpen(path, newWindow, view)) };
  const missing = useMissing();
  return (
    <aside data-tour="projects" className="zone-bar relative flex min-h-0 min-w-0 flex-col items-center border-r border-line bg-panel">
      <header className="zone-tabs flex h-11 w-full shrink-0 items-center justify-center border-b border-line bg-panel">
        {/* The logo is the CodeDeck menu (user, 2026-12-29): the welcome with the computer check, which it opened
            before, is in there. A dot when something essential is missing */}
        <AppMenu missing={missing} />
      </header>
      <ProjectBar inWindow={inWindow} onManage={() => onManage(true)} />
      <NextWaiting inWindow={inWindow} on={!managing} />
      {managing && <Manage inWindow={inWindow} onClose={() => onManage(false)} />}
    </aside>
  );
});

/** Ctrl+. in the project: to the next session that waits, here or in another project. A part of its own, so that
 *  what the sessions of other projects do does not draw the column. */
function NextWaiting({ inWindow, on }: { inWindow: InWindow; on: boolean }) {
  const [projects] = useOverview();
  const shown = useShownSession();
  const go = ({ project, session }: Row) => inWindow.onOpen(project.path, !!project.label && project.path !== inWindow.current, homeOf(session));
  useNextWaiting(() => rowsOf(projects, Date.now()), shown, go, on);
  return null;
}

/** The overview over the whole window (E32): the project underneath stays as it was left, Escape goes back to it. */
function Manage({ inWindow, onClose }: { inWindow: InWindow; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // The keys go here, not on to the field of the conversation underneath
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    // The project shows at the edge, dimmed: one sees that this lies over it, and that it is still there. Out of
    // the project bar, whose area would lend it its colours
    <Overlay>
      <div className="board-in fixed inset-0 z-40 bg-black/60 p-7 max-[1000px]:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div ref={box} role="dialog" tabIndex={-1} aria-label={t("Control room")} className="board-lit h-full overflow-hidden rounded-2xl outline-none">
          <OverviewApp inWindow={inWindow} onClose={onClose} />
        </div>
      </div>
    </Overlay>
  );
}

/** The essentials the computer check misses (names), asked again when what the computer offers changes. */
function useMissing(): string[] {
  const machine = usePlatform();
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void checkup(false).then((checks) => live && setMissing(missingNames(checks)));
    return () => void (live = false);
  }, [machine]);
  return missing;
}
