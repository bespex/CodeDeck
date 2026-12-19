import type { ProjectInfo } from "../backend";
import { drawn } from "../perf";
import OverviewApp, { type InWindow } from "./OverviewApp";
import { memo, useEffect, useState } from "react";
import { ProjectBar } from "./ProjectBar";
import { AppMenu } from "./HeaderBar";
import { checkup, openWelcome } from "../backend";
import { missingNames } from "./Welcome";
import { usePlatform } from "../platform";
import { Tooltip, ToolTipBody } from "./Tooltip";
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
 * The left column of a project window (E8, docs/ENTSCHLACKEN.md 2): the logo (welcome and computer check)
 * with the CodeDeck menu beside it, then the project bar (`ProjectBar`): the button for every project
 * (`Picker`) on top, the quick settings at its foot (user, 2026-12-19: the foot was overlooked). The project management (group cards, details, adding projects; T44)
 * opens as a dialog over the window from "Manage projects…" in the picker or Ctrl+Shift+P.
 */
export const ProjectsPanel = memo(function ProjectsPanel({ project, onOpen, managing, onManage }: Props) {
  drawn("Projects");
  // Choosing a project closes the list it was chosen in
  const inWindow: InWindow = { current: project?.path ?? null, onOpen: (path, newWindow, view) => (onManage(false), onOpen(path, newWindow, view)) };
  const missing = useMissing();
  return (
    <aside data-tour="projects" className="zone-bar relative flex min-h-0 min-w-0 flex-col items-center border-r border-line bg-panel">
      <Tooltip
        area
        className="block w-full shrink-0"
        content={<ToolTipBody says={missing.length ? t("CodeDeck needs something that is missing: {names}.", { names: missing.join(", ") }) : t("Welcome and computer check")} hint={t("What CodeDeck found on this computer, and what it is for")} />}
      >
        <header className="zone-tabs grid h-11 w-full grid-cols-2 place-items-center border-b border-line bg-panel px-0.5">
          {/* The logo is CodeDeck itself: the welcome with the computer check (user, 2026-12-09); the project
              management moved to the picker below and Ctrl+Shift+P. A dot when something essential is missing */}
          <button type="button" aria-label={t("Welcome and computer check")} onClick={() => void openWelcome()}
            // It opens something, so it answers the mouse like every other button: a raised ground, and the logo a little larger
            className="group/logo relative rounded-md p-1 transition-colors hover:bg-raised focus-visible:bg-raised"
          >
            <img src="/codedeck.svg" alt="" className="size-6 transition-transform duration-150 group-hover/logo:scale-110" />
            {missing.length > 0 && <span className="absolute top-0.5 right-0.5 size-2 rounded-full border border-panel bg-problem" />}
          </button>
          {/* The CodeDeck menu beside the logo (user, 2026-12-19): the row under it is the projects' */}
          <div className="relative">
            <AppMenu inBar />
          </div>
        </header>
      </Tooltip>
      <ProjectBar inWindow={inWindow} onManage={() => onManage(true)} />
      {managing && <Manage inWindow={inWindow} onClose={() => onManage(false)} />}
    </aside>
  );
});

/** The project management as a dialog over the window (T44): the same view as the start page. A
 *  click beside it or Escape (when nothing else is open) closes it. */
function Manage({ inWindow, onClose }: { inWindow: InWindow; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-label={t("Projects")}
        className="h-[min(720px,90vh)] w-[min(1080px,94vw)] overflow-hidden rounded-xl border border-overlay-line shadow-[0_24px_60px_-10px_rgba(0,0,0,0.75)]"
      >
        <OverviewApp inWindow={inWindow} onClose={onClose} />
      </div>
    </div>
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
