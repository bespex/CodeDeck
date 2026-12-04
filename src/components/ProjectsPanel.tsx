import type { AssistantState, ProjectInfo } from "../backend";
import OverviewApp, { type InWindow } from "./OverviewApp";
import { ProjectBar } from "./ProjectBar";
import { AppMenu } from "./HeaderBar";
import { BAR_HEIGHT } from "./StatusBar";
import { Tooltip, ToolTipBody } from "./Tooltip";
import { t } from "../i18n";

interface Props {
  project: ProjectInfo | null;
  assistant: AssistantState;
  /** Shows a project in this window or a new one (App's `open`) */
  onOpen: InWindow["onOpen"];
  /** The whole project list is unfolded over the window ("Manage projects…") */
  managing: boolean;
  onManage: (open: boolean) => void;
}

/**
 * The left column of a project window (E8, docs/ENTSCHLACKEN.md 2): the logo with the menus, then the
 * project bar (`ProjectBar`). The project management (group cards, details, adding projects; T44)
 * opens as a dialog over the window from "Manage projects…", Ctrl+Shift+P or a click on the logo.
 */
export function ProjectsPanel({ project, assistant, onOpen, managing, onManage }: Props) {
  // Choosing a project closes the list it was chosen in
  const inWindow: InWindow = { current: project?.path ?? null, onOpen: (path, newWindow, view) => (onManage(false), onOpen(path, newWindow, view)) };
  return (
    <aside data-tour="projects" className="zone-bar relative flex min-h-0 min-w-0 flex-col items-center border-r border-line bg-panel">
      <Tooltip area className="block w-full shrink-0" content={<ToolTipBody says={t("Your projects at hand")} hint={t("A click on the logo opens the project management")} />}>
        <header className="zone-tabs flex h-11 w-full items-center justify-center border-b border-line bg-panel">
          <button type="button" aria-label={t("Manage projects…")} aria-pressed={managing} onClick={() => onManage(!managing)}
            // It opens something, so it answers the mouse like every other button: a raised ground, and the logo a little larger
            className={`group/logo rounded-md p-1 transition-colors hover:bg-raised focus-visible:bg-raised ${managing ? "bg-raised" : ""}`}
          >
            <img src="/codedeck.svg" alt="" className="size-6 transition-transform duration-150 group-hover/logo:scale-110" />
          </button>
        </header>
      </Tooltip>
      {/* `relative`: the menu hangs under its button and moves inside the window by itself */}
      <div className={`flex ${BAR_HEIGHT} w-full shrink-0 items-center justify-center border-b border-line`}>
        <div className="relative">
          <AppMenu assistant={assistant} />
        </div>
      </div>
      <ProjectBar inWindow={inWindow} onManage={() => onManage(true)} />
      {managing && <Manage inWindow={inWindow} onClose={() => onManage(false)} />}
    </aside>
  );
}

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
