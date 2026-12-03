import { useEffect } from "react";
import { X } from "lucide-react";
import type { AssistantState, ProjectInfo } from "../backend";
import OverviewApp, { type InWindow } from "./OverviewApp";
import { ProjectBar } from "./ProjectBar";
import { AppMenu, QuickSettings } from "./HeaderBar";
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
 * project bar (`ProjectBar`). The whole list as before (groups, dragging, a row's menu, today's list,
 * adding projects) unfolds over the window from "Manage projects…" or a click on the logo.
 */
export function ProjectsPanel({ project, assistant, onOpen, managing, onManage }: Props) {
  // Choosing a project closes the list it was chosen in
  const inWindow: InWindow = { current: project?.path ?? null, onOpen: (path, newWindow, view) => (onManage(false), onOpen(path, newWindow, view)) };
  return (
    <aside data-tour="projects" className="zone-files relative flex min-h-0 min-w-0 flex-col items-center border-r border-line bg-panel">
      <Tooltip area className="block w-full shrink-0" content={<ToolTipBody says={t("Your projects at hand")} hint={t("A click on the logo shows all projects")} />}>
        <header className="zone-tabs flex h-11 w-full items-center justify-center border-b border-line bg-panel">
          <button type="button" aria-label={t("Manage projects…")} aria-pressed={managing} onClick={() => onManage(!managing)} className="rounded-md p-0.5 hover:bg-raised">
            <img src="/codedeck.svg" alt="" className="size-6" />
          </button>
        </header>
      </Tooltip>
      {/* `relative`: the menu hangs under its button and moves inside the window by itself */}
      <div className="flex w-full flex-col items-center border-b border-line/60 py-1.5">
        <div className="relative">
          <AppMenu assistant={assistant} />
        </div>
      </div>
      <ProjectBar inWindow={inWindow} onManage={() => onManage(true)} />
      {/* A small toolbar at the foot of the bar (user, 2026-12-03): the quick settings, opening upwards */}
      <div className="flex w-full shrink-0 items-center justify-center border-t border-line/60 py-1">
        <div className="relative">
          <QuickSettings below />
        </div>
      </div>
      {managing && <Manage inWindow={inWindow} onClose={() => onManage(false)} />}
    </aside>
  );
}

/** The whole project list, unfolded beside the bar over the window; Escape or a click beside it folds it. */
function Manage({ inWindow, onClose }: { inWindow: InWindow; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[role=menu],[role=dialog][aria-modal]") && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-30" onMouseDown={onClose} />
      <div role="region" aria-label={t("All projects")} className="absolute top-0 bottom-0 left-full z-40 flex w-[300px] flex-col border-r border-line bg-panel shadow-[8px_0_24px_rgba(0,0,0,0.35)]">
        <header className="zone-tabs flex h-11 shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-3">
          <span className="flex-1 text-[14px] font-semibold text-slate-100">{t("Projects")}</span>
          <button type="button" aria-label={t("Close")} title={t("Close (Esc)")} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-raised hover:text-slate-100">
            <X className="size-4" />
          </button>
        </header>
        <OverviewApp inWindow={inWindow} />
      </div>
    </>
  );
}
