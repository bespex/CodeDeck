import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { drawn } from "./perf";
import { FilesPanel } from "./components/FilesPanel";
import { GitLog } from "./components/GitLog";
import { Deck } from "./components/Deck";
import { SessionsPanel } from "./components/SessionsPanel";
import { arrive, atSession } from "./arrival";
import { arrival, overviewState, overviewToFront, closeWindow, live, onOpenView, openProject, openSettings, openWindow, projectInfo, type ProjectInfo } from "./backend";
import { currentView, openView, setCovered, type ViewId } from "./view";
import { useDirqComments } from "./dirqComments";
import { useAnswerNotesReader } from "./answerNotes";
import { recall, remember, showProject, switchTook } from "./projectMemory";
import { useGit } from "./git";
import { SessionMarksContext, sessionMarks, elsewhereOf, touchedFiles, useAssistant } from "./assistant";
import { RepoActions, type Anchor } from "./components/RepoActions";
import { useAttention } from "./attention";
import { setNewsProject } from "./news";
import { Dialogs } from "./components/Dialogs";
import { ModelChangesDialog } from "./components/ModelChangesDialog";
import { openDialog } from "./dialogs";
import { revealInTree } from "./fileView";
import { projectSwitched } from "./windowIcon";
import { shownSessionMoves } from "./talk";
import { FilesWidthContext, useLayout } from "./layout";
import { ProjectsPanel } from "./components/ProjectsPanel";
import { isApart, recentOf, useApart, useOverview } from "./projects";
import { Splitter } from "./components/Splitter";
import { Boundary } from "./components/Failures";
import { t } from "./i18n";
import { useSnapshots } from "./history";
import { UncommittedContext, useUncommittedReader } from "./uncommitted";
import { OpinionsContext, useOpinionsReader } from "./opinions";
import { WindowFactsContext } from "./windowFacts";

export default function App() {
  drawn("App");
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const git = useGit(project?.path);
  // What was seen in the Workbench is kept per project
  useEffect(() => setNewsProject(project?.path ?? null), [project?.path]);
  const assistant = useAssistant();
  // Window title, taskbar and desktop notification for what needs the user while they look elsewhere
  useAttention(assistant, project?.name);
  // Sessions of a project below or above this one (an umbrella) are marked as such
  const [overview] = useOverview();
  // The overview changes with every event of any project (its sessions, git, workbench); the marks need
  // only which projects are listed where, by what name and colour. Without this every file row was
  // drawn again whenever anything happened in any project (2026-12-09)
  const listedKey = JSON.stringify(overview.map((p) => [p.path, p.listed, p.name, p.color]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const listedProjects = useMemo(() => overview, [listedKey]);
  // The marks reach every row of the file list: made anew only when what they are made of changes (the
  // sessions' signs, folders and written files), not with each event of a working session
  const marksFrom = JSON.stringify([assistant.identities, assistant.sessions.map((s) => [s.id, s.home, s.cwd, s.color, s.short, s.title, s.touched])]);
  const marks = useMemo(
    () => sessionMarks(assistant, (cwd) => (project ? elsewhereOf(project.path, cwd, listedProjects, project.crumbs[0]?.label === "~" ? project.crumbs[0].path : undefined) : null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [marksFrom, project, listedProjects],
  );
  // Snapshots and what is uncommitted: read once here for the file list, its card and the deck
  const { snapshots, reload: reloadSnapshots } = useSnapshots(git.repos);
  const uncommitted = useUncommittedReader(project?.path, git.repos, snapshots, assistant.sessions);
  // Comments written in Dirq go into the files as `@ai`, like those written at a diff here (E6)
  useDirqComments();
  useAnswerNotesReader();
  // Git actions of one repository, hanging at the element that opened them
  const [actions, setActions] = useState<{ repo: string; anchor: Anchor } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  // Widths of file list and right column, as the user left them in this project
  // The overview lies over the window (E32); standing apart, its own window comes to the front instead
  const [managing, setManaging] = useState(false);
  const manage = useCallback((open: boolean) => (open && isApart() ? void overviewToFront() : setManaging(open)), []);
  const managed = useRef(managing);
  managed.current = managing;
  useEffect(() => setCovered(managing), [managing]);
  const apart = useApart();
  useEffect(() => void (apart && setManaging(false)), [apart]);
  const layout = useLayout(project?.path);
  const filesWidth = useMemo(() => ({ width: layout.files, set: (width: number) => layout.resize("files", width, true) }), [layout.files, layout.resize]);
  // For the key handler, which is set up once: the project shown and the way to show another
  const currentPath = useRef<string | null>(null);
  currentPath.current = project?.path ?? null;
  const openRef = useRef<(path: string, newWindow: boolean) => Promise<unknown>>(async () => {});
  // Ctrl+Shift+G shows and hides the git commands from anywhere, Ctrl+L the control room
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key === "Tab") {
        // Back to the project shown before (user, 2026-11-19: two projects one moves between)
        e.preventDefault();
        void overviewState().then((all) => {
          const previous = recentOf(all, currentPath.current)[0];
          if (previous) void openRef.current(previous.path, false);
        });
      } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "w") {
        // Close project: the window goes with it (docs/UMSETZUNG.md "Projektliste im Fenster statt Übersicht")
        e.preventDefault();
        void closeWindow();
      } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "g") {
        // The git actions of the project's repository, as a click on git's button in the file column
        // (the branch in its toolbar) does; again closes them (user, 2026-11-21)
        e.preventDefault();
        document.querySelector<HTMLElement>("[data-git-actions]")?.click();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        setLogOpen((o) => !o);
      } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
        // The control room opens over the window and closes again (L as in Leitstand and the global Ctrl+Alt+L, user
        // 2026-12-29)
        e.preventDefault();
        manage(!managed.current);
      }
    };
    window.addEventListener("keydown", onKey);
    // The overview of all projects opens a view here (docs/UEBERSICHT.md)
    // Its dialogs too: they need more room than the overview has
    const stopView = onOpenView((view) => {
      if (view === "settings") void openSettings();
      else if (view === "about" || view === "shortcuts") openDialog({ kind: view });
      else arrive(view);
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      stopView();
    };
  }, []);
  const actionsRepo = actions && git.repos.find((r) => r.path === actions.repo);
  const openActions = (repo: string, element: HTMLElement, above: boolean) =>
    setActions((current) =>
      current?.repo === repo ? null : { repo, anchor: { element, rect: element.getBoundingClientRect(), above } },
    );

  useEffect(() => {
    projectInfo().then((info) => {
      showProject(info?.path ?? null);
      setProject(info);
    });
    // Opened from the overview at one of its sessions
    void arrival().then((at) => at && arrive(at));
  }, []);
  // A session to arrive at waits until the project is drawn: the deck of the one before would take it
  const arriving = useRef<string | null>(null);
  useEffect(() => {
    const at = arriving.current;
    arriving.current = null;
    if (at) arrive(at);
  }, [project?.path]);

  // How long a switch takes until files and git are there: the measure for keeping one web view per
  // window (docs/UMSETZUNG.md "Projektliste im Fenster statt Übersicht", step a)
  const switchStart = useRef<{ at: number; unloaded: boolean } | null>(null);
  useEffect(() => {
    const start = switchStart.current;
    if (!start) return;
    // Right after the switch `loaded` still tells of the old project: only a load after it counts
    if (!git.loaded) start.unloaded = true;
    else if (start.unloaded) {
      const ms = performance.now() - start.at;
      switchStart.current = null;
      switchTook(ms);
      console.info(`CodeDeck: project switch took ${Math.round(ms)} ms`);
    }
  }, [git.loaded, project?.path]);

  // Here: the panels start fresh via `key`, but what the window showed of the old project stays with
  // it and comes back with it (selection, view, open folders, the deck's point)
  const open = async (path: string, newWindow: boolean, view?: string) => {
    if (newWindow) return openWindow(path, view);
    // The project shown already: only the view the list asked for
    if (path === project?.path) return void (view && arrive(view));
    switchStart.current = { at: performance.now(), unloaded: false };
    const old = project?.path ?? null;
    remember(old, "selected", selected);
    remember(old, "view", currentView());
    const next = await openProject(path).catch((e) => {
      // Not shown after all: nothing to measure. The failure is told like any other
      switchStart.current = null;
      throw e;
    });
    projectSwitched();
    showProject(next.path);
    shownSessionMoves(old, next.path, assistant.sessions);
    setSelected(recall<string | null>(next.path, "selected") ?? null);
    const session = view && atSession(view) ? view : null;
    arriving.current = session;
    openView((session ? undefined : (view as ViewId | undefined)) ?? recall<ViewId>(next.path, "view") ?? "changes");
    setActions(null);
    setProject(next);
  };
  openRef.current = open;
  // The preview has no project menu yet: a way to switch for checking with tools/shot.mjs
  if (!live) (window as unknown as { openProject?: typeof open }).openProject = open;

  const showFile = (path: string) => {
    setSelected(path);
    revealInTree(path);
  };
  const opinions = useOpinionsReader(project?.path, assistant, git.repos);

  // The columns are drawn only when what they are given changes (`memo`): what they get must stay the
  // same object until it says something new. Handlers that read the latest state go through `useStable`
  const openStable = useStable(open);
  const openFromList = useStable((path: string, newWindow: boolean, view?: string) => void open(path, newWindow, view));
  const openActionsStable = useStable(openActions);
  const showFileStable = useStable(showFile);
  const toggleLog = useCallback(() => setLogOpen((o) => !o), []);
  const clearSelection = useCallback(() => setSelected(null), []);
  // The files the sessions wrote: a new map only when one of them wrote, not with every event
  const touchedNow = touchedFiles(assistant);
  const touchedKey = [...touchedNow].map(([path, at]) => `${path}\u0000${at}`).join("\u0001");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const touched = useMemo(() => touchedNow, [touchedKey]);

  // One object while nothing in it changed: every part that reads it would draw again
  const facts = useMemo(() => ({ project: project?.path ?? null, assistant, git }), [project?.path, assistant, git]);

  return (
    <WindowFactsContext.Provider value={facts}>
    <SessionMarksContext.Provider value={marks}>
    <UncommittedContext.Provider value={uncommitted}>
    <OpinionsContext.Provider value={opinions}>
    <FilesWidthContext.Provider value={filesWidth}>
    <div className="flex h-full flex-col">
      <div data-columns className="grid min-h-0 flex-1" style={{ gridTemplateColumns: layout.columns }}>
        <Boundary name={t("Projects")} again={project?.path}>
          <ProjectsPanel project={project} onOpen={openFromList} managing={managing} onManage={manage} />
        </Boundary>
        {/* Made anew for each project, as the deck and the file list: its parts read the project's account
            once (usage, the sessions' tool) and would otherwise keep the old project's */}
        <Boundary name={t("Sessions")} again={project?.path}>
          <SessionsPanel
            key={`sessions:${project?.path}`}
            assistant={assistant}
            onShowFile={showFileStable}
            git={git}
            project={project}
            onOpenProject={openStable}
            onToggleLog={toggleLog}
          />
        </Boundary>
        <Splitter side="right" onResize={layout.resize} />
        <Boundary name={t("Files")} again={project?.path}>
        <FilesPanel
          key={`files:${project?.path}`}
          project={project}
          git={git}
          selected={selected}
          onSelect={setSelected}
          onClearSelection={clearSelection}
          onOpenProject={openStable}
          onToggleLog={toggleLog}
          logOpen={logOpen}
          onRepoActions={openActionsStable}
          touched={touched}
        />
        </Boundary>
        <Splitter side="files" onResize={layout.resize} />
        <Boundary name={t("Changes, Workbench, Activity")} again={project?.path}>
          <Deck key={`deck:${project?.path}`} git={git} selected={selected} assistant={assistant} snapshots={snapshots} reloadSnapshots={reloadSnapshots} />
        </Boundary>
      </div>
      {logOpen && <GitLog onClose={() => setLogOpen(false)} />}
      <Dialogs assistant={assistant} />
      <ModelChangesDialog harnesses={assistant.harnesses} />
      {actions && actionsRepo && (
        <RepoActions
          key={actions.repo}
          repo={actionsRepo}
          anchor={actions.anchor}
          onClose={() => setActions(null)}
          onDone={git.refresh}
        />
      )}
    </div>
    </FilesWidthContext.Provider>
    </OpinionsContext.Provider>
    </UncommittedContext.Provider>
    </SessionMarksContext.Provider>
    </WindowFactsContext.Provider>
  );
}

/** A function that stays the same object and always calls the latest `fn`: for handlers given to columns
 *  that are drawn only when their props change. */
function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}
