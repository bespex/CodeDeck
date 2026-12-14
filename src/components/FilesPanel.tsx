import { Fragment, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { drawn } from "../perf";
import { FILE_WIDTHS, FilesWidthContext } from "../layout";
import {
  Braces,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CodeXml,
  File,
  FileText,
  Folder,
  FolderGit2,
  FolderInput,
  GitBranch,
  GitFork,
  FolderOpen,
  Eye,
  FolderSearch,
  Quote,
  Search,
  Settings2,
  FolderTree,
  AppWindow,
  Copy,
  EyeOff,
  FileDiff,
  FilePlus,
  FolderPlus,
  Pin,
  PinOff,
  Pencil,
  SlidersHorizontal,
  SquareTerminal,
  Trash2,
  LocateFixed,
  Filter,
  ScanSearch,
  Forward,
} from "lucide-react";
import { dragOut, live, onDragOutEnded, onFilesDropped, onFsChanged, openPath, openTerminalIn, pathCreate, pathDrop, pathMove, pathRename, pathStats, pathTrash, projectFiles, readDir, showInFileManager, tokensFor, type Entry, type ProjectInfo, type RepoStatus } from "../backend";
import { hiddenBy, isPinned, onReveal, onScratchKind, PINNED_SHOWN, standsOut, under, useFileMarks, useFileSettings, type FileSettings } from "../fileView";
import { compactRow, standsFor, topOf, type TreeEntry } from "../compactTree";
import { GUIDE_ROLES, useGuides } from "../guides";
import { askReview } from "../review";
import { askPassOn } from "./PassOnDialog";
import type { GuideRole } from "../backend";
import type { FileMarkKind, FileMarks } from "../backend";
import { openHintsOf, useHintFiles } from "../markers";
import { CHIP_GROUPS, groupOf, search, type Chip, type ChipGroup } from "../fileFind";
import { revealInTree } from "../fileView";
import { openView } from "../view";
import { usePopover } from "./ProjectHeader";
import { Heading, Panel } from "./HeaderBar";
import { size } from "./views/units";
import type { GitState } from "../backend";
import { aheadBehind, stateMeaning, stateSymbol, type GitView } from "../git";
import { Tooltip } from "./Tooltip";
import { FileSigns, FileTools, PinMark, useFileFacts, ViewedCircle } from "./FileLine";
import { AlignedSigns, HoverTools, PinTool, ReferenceTool, SignPlace, SignsWithTools, ToolGap, useAlignedSigns } from "./RowTools";
import { FileCard } from "./FileCard";
import { useUncommitted } from "../uncommitted";
import { useReviewed } from "../reviewed";
import { useFlagOpen } from "./views/LookCard";
import { SessionBadge } from "./SessionBadge";
import { pathItems, useContextMenu, type MenuItem } from "./ContextMenu";
import { openAs } from "../apps";
import { useHoveredSession, useSessionMarks, sessionName } from "../assistant";
import { RepoTooltip } from "./RepoTooltip";
import { type OpenProject } from "./ProjectHeader";
import { BAR_HEIGHT, FilesFoot, GitGroup } from "./StatusBar";
import { usePerProject } from "../projectMemory";
import { inScratch, moveIntoProject, scratchKind, SCRATCH_DRAG, type ScratchKind } from "../scratch";
import { plural, t } from "../i18n";
import { commentsReference, fileReference, filesReference } from "../reference";
import { baseName, parentOf } from "../paths";

/** Entries of the tree being dragged to another folder of it: their paths, as JSON. */
const TREE_DRAG = "application/x-codedeck-paths";
/** The paths of the drag under way, for the folders to tell while it passes whether they take it
 * (the data itself is only readable on the drop) */
let dragged: string[] = [];
/**
 * The drag of the tree runs as the files themselves (`dragOut`, live only): over this window it comes
 * back as a drag from outside, known by this flag, and its drop moves them as in the tree.
 */
let draggingOut = false;
/** A `file://` URI of an absolute path, each part percent-encoded as other programs expect. */
const fileUri = (path: string) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;
/** A drag from the tree may go into `dir`: not into itself or below, not where it already is. */
const treeTakes = (e: DragEvent, dir: string) =>
  (e.dataTransfer.types.includes(TREE_DRAG) || (draggingOut && e.dataTransfer.types.includes("text/uri-list"))) &&
  dragged.length > 0 && dragged.every((path) => !under(dir, path) && parentOf(path) !== dir);
/**
 * Files from another program (a file manager): the page learns only that there are some. WebKitGTK
 * names a drag from Nemo by its `text/uri-list` alone, without `Files`; a drag of this page carries
 * one too, but also its own type.
 */
const fromOutside = (e: DragEvent) =>
  !draggingOut &&
  (e.dataTransfer.types.includes("Files") ||
  (e.dataTransfer.types.includes("text/uri-list") && !e.dataTransfer.types.includes(TREE_DRAG) && !e.dataTransfer.types.includes(SCRATCH_DRAG)));
const takesFiles = (e: DragEvent, dir: string) => fromOutside(e) && dir.split("/")[0] !== ".git";
/**
 * The folder of the tree a drop would land in, as the last dragover said (`null`: none takes it).
 * Tauri reports a drop that carries files (from a file manager, or a row of the tree, which carries
 * its files for other programs) with the paths but without the place, and the page never sees it.
 */
let overDir: string | null = null;
/**
 * Copy or move, as the last dragover said. The page learns the keys only from what the drag still
 * allows (WebKitGTK, measured): Ctrl leaves `copy`, Shift `move`, no key more (`all`, `copyMove`).
 * Without a key, files from elsewhere are copied, the tree's own moved, as in a file manager.
 */
let overMode: "copy" | "move" = "copy";
const modeOf = (e: DragEvent, own: boolean): "copy" | "move" => {
  const allowed = e.dataTransfer.effectAllowed;
  return allowed === "move" ? "move" : allowed === "copy" ? "copy" : own ? "move" : "copy";
};
// Every dragover starts without a taker; the rows and the space below set theirs after this
window.addEventListener("dragover", () => void (overDir = null), true);
/** When the page itself took the last drag of the tree (if Tauri left it the drop), not to take it twice. */
let tookInPage = 0;
/** At most this many folders open with "Expand all": a big project would take too long. */
const EXPAND_MAX = 300;

/** Moves entries of the tree into a folder (`""`: the top) and shows where the first one went. */
function moveInTree(paths: string[], dir: string, tree: TreeState) {
  pathMove(paths, dir)
    .then((moved) => {
      [...new Set([...paths.map(parentOf), dir])].forEach(tree.reload);
      tree.followMoves(moved);
      if (moved[0]) setTimeout(() => revealInTree(moved[0][1]), 50);
    })
    .catch((e) => tree.fail(String(e)));
}

/**
 * A tooltip that says what the sign means and, below it, which sessions changed the entry since the
 * commit, one to a line with their badge: a name alone is not clear (user, 2026-12-06).
 */
function ChangedBy({ says, sessions, className, children }: { says: string; sessions: string[]; className: string; children: ReactNode }) {
  const marks = useSessionMarks();
  const known = sessions.map((id) => marks.of(id)).filter((m) => m !== null);
  return (
    <Tooltip
      className={className}
      content={
        <div className="flex flex-col gap-1">
          <div>{says}</div>
          {known.length > 0 && (
            <>
              <div className="text-[11px] text-slate-500">{t("Changed since the commit by")}</div>
              {known.map((m, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <SessionBadge mark={m} titled={false} />
                  <span>{sessionName(m)}</span>
                </div>
              ))}
            </>
          )}
        </div>
      }
    >
      {/* An empty title: the row's own tooltip stays away while this one shows (as in `HoverTools`) */}
      <span title="" className="contents">
        {children}
      </span>
    </Tooltip>
  );
}

/** A folder's dot grows with the number of files changed inside: 1, 2–3, 4–7, more (user, 2026-12-06) */
const folderDot = (files: number): CSSProperties => {
  const size = files > 7 ? 8 : files > 3 ? 6 : files > 1 ? 5 : 4;
  return { width: size, height: size };
};

/** How long a changed file keeps its dot (user, 2026-12-06: 5 minutes). */
const RECENT_MS = 5 * 60 * 1000;

/** The three status tones, see index.css. */
const stateColor: Record<GitState, string> = {
  M: "text-changed",
  R: "text-moved",
  A: "text-added",
  "?": "text-added",
  D: "text-problem",
  U: "text-problem",
};

function iconFor(name: string) {
  if (name.endsWith(".json")) return Braces;
  if (name.endsWith(".xml")) return CodeXml;
  if (name.endsWith(".md")) return FileText;
  if (name.endsWith(".toml")) return Settings2;
  return File;
}

interface Props {
  project: ProjectInfo | null;
  git: GitView;
  selected: string | null;
  onSelect: (path: string) => void;
  /** No file chosen any more: the card shows the overview */
  onClearSelection: () => void;
  onOpenProject: OpenProject;
  onToggleLog: () => void;
  logOpen: boolean;
  /** Open the Git actions of a repository at the given element */
  onRepoActions: (repo: string, at: HTMLElement, above: boolean) => void;
  /** Files an assistant wrote, with the time (ms) of its latest write */
  touched: Map<string, number>;
}

/** Listings by directory path. Only directories that were opened are in here. */
type Listings = Record<string, Entry[]>;

export const FilesPanel = memo(function FilesPanel(props: Props) {
  drawn("Files");
  const [listings, setListings] = useState<Listings>({});
  // Open folders and the filter come back with the project (projectMemory)
  const [open, setOpen] = usePerProject<Set<string>>("openFolders", () => new Set());
  const [recent, setRecent] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = usePerProject("fileFilter", () => "");
  // What is loaded, readable from the change listener without re-subscribing
  const loaded = useRef<Set<string>>(new Set());

  const load = useCallback(async (dir: string) => {
    try {
      const entries = await readDir(dir);
      loaded.current.add(dir);
      setListings((current) => ({ ...current, [dir]: entries }));
    } catch (e) {
      // The directory is gone: forget it and everything below
      const below = (path: string) => path === dir || path.startsWith(`${dir}/`);
      loaded.current.forEach((path) => below(path) && loaded.current.delete(path));
      setListings((current) => Object.fromEntries(Object.entries(current).filter(([p]) => !below(p))));
      setOpen((current) => new Set([...current].filter((p) => !below(p))));
      if (dir === "") setError(String(e));
    }
  }, []);

  useEffect(() => {
    load("");
    // Folders that were open when the project was left: their listings again
    open.forEach((dir) => void load(dir));
    return onFsChanged((change) => {
      change.dirs.filter((dir) => loaded.current.has(dir)).forEach(load);
      const now = Date.now();
      setRecent((current) => ({
        ...current,
        ...Object.fromEntries(change.paths.map((path) => [path, now])),
      }));
    });
  }, [load]);

  // Let the dots expire
  const hasRecent = Object.keys(recent).length > 0;
  useEffect(() => {
    if (!hasRecent) return;
    const timer = setInterval(() => {
      const limit = Date.now() - RECENT_MS;
      setRecent((current) => Object.fromEntries(Object.entries(current).filter(([, t]) => t > limit)));
    }, 10_000);
    return () => clearInterval(timer);
  }, [hasRecent]);

  const toggle = (dir: string) => {
    const next = new Set(open);
    if (next.delete(dir)) {
      setOpen(next);
      return;
    }
    next.add(dir);
    // Folders joined into its row count as open too: it stays in sight when they part again
    for (let up = parentOf(dir); up; up = parentOf(up)) if (loaded.current.has(up)) next.add(up);
    setOpen(next);
    if (!loaded.current.has(dir)) load(dir);
  };

  // Every folder down from the top, as far as they are shown: hidden ones (git-ignored, the
  // defaults, the user's) stay closed, and at most EXPAND_MAX open
  const expandAll = async () => {
    const found: Listings = {};
    const opened: string[] = [];
    let level = [""];
    while (level.length > 0 && opened.length < EXPAND_MAX) {
      const read = await Promise.all(level.map((dir) => readDir(dir).then((entries) => [dir, entries] as const, () => null)));
      level = [];
      for (const [dir, entries] of read.filter((r) => r !== null)) {
        found[dir] = entries;
        loaded.current.add(dir);
        for (const e of entries) {
          if (!e.isDir || hiddenBy(e.path, fileSettings, marks, ignored) || opened.length >= EXPAND_MAX) continue;
          opened.push(e.path);
          level.push(e.path);
        }
      }
    }
    setListings((current) => ({ ...current, ...found }));
    setOpen((current) => new Set([...current, ...opened]));
  };

  const [fileSettings, changeFileSettings] = useFileSettings();
  const [marks, setMark, rereadMarks] = useFileMarks(props.project?.path);
  const hints = useHintFiles();
  const guideList = useGuides(props.project?.path);
  const guides = useMemo(() => new Map(guideList.map((g) => [g.path, g.role])), [guideList]);
  const ignored = useMemo(() => props.git.repos.flatMap((r) => r.ignored ?? []), [props.git.repos]);
  // Deleted and not committed: no longer on disk, still worth a grey line where they were
  const deleted = useMemo(() => props.git.repos.flatMap((r) => r.files.filter((f) => f.state === "D" && !f.dir).map((f) => f.path)), [props.git.repos]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // The entry shown last by "Show in tree" stays in the tree though hidden (a draft in `.scratch/`),
  // until another is shown: it lights up only briefly, but was asked for
  const [revealed, setRevealed] = useState<string | null>(null);
  // Several entries chosen (Ctrl/Shift+click, Shift+arrows); the cursor is where the keys act
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [chips, setChips] = usePerProject<Chip[]>("fileChips", () => []);
  // The scratch files of one kind, asked for from the scratch line of the Workbench (U8.5)
  const [kindFilter, setKindFilter] = useState<ScratchKind | null>(null);
  const [allFiles, setAllFiles] = useState<string[] | null>(null);

  // "Show in tree" from anywhere: the list opens, the folders on the way too, the entry lights up
  useEffect(
    () =>
      onReveal((path) => {
        // From a search or a filter back to the tree, where the entry is shown
        setQuery("");
        setChips((chips) => chips.filter((c) => groupOf(c) === "also"));
        setKindFilter(null);
        const parts = path.split("/");
        const dirs = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
        setOpen((current) => new Set([...current, ...dirs]));
        dirs.forEach((dir) => !loaded.current.has(dir) && void load(dir));
        setFlash(path);
        setRevealed(path);
        setTimeout(() => document.querySelector(`[data-tree-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 350);
        setTimeout(() => setFlash((f) => (f === path ? null : f)), 2600);
      }),
    [load, setOpen, setQuery, setChips],
  );

  useEffect(
    () =>
      onScratchKind((kind) => {
        setQuery("");
        setChips([]);
        setKindFilter(kind);
      }),
    [setQuery, setChips],
  );

  const needle = query.trim().toLowerCase();
  const uncommitted = useUncommitted();
  const reviewed = useReviewed();
  const flagOpen = useFlagOpen();
  // Filters from before (important, attached) are dropped
  const filters = chips.filter((c) => groupOf(c) !== null);
  const also = { hidden: filters.includes("hidden"), ignored: filters.includes("ignored") };
  // A search or a filter: a flat list of what is found in the whole project instead of the tree.
  // "Also" alone keeps the tree and lets hidden things in
  const listMode = needle !== "" || filters.some((c) => groupOf(c) !== "also") || kindFilter !== null;
  useEffect(() => {
    if (!listMode) return;
    let timer: ReturnType<typeof setTimeout>;
    const read = () => void projectFiles().then(setAllFiles).catch((e) => setError(String(e)));
    read();
    // Files come and go while one searches: read again when the folder changes
    const stop = onFsChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(read, 800);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [listMode]);
  const results = useMemo(() => {
    if (!listMode) return [];
    const gitFiles = props.git.repos.flatMap((r) => r.files);
    const state = new Map(gitFiles.map((f) => [f.path, f]));
    const untrackedDirs = gitFiles.filter((f) => f.dir && f.state === "?").map((f) => f.path);
    const files = new Set(allFiles ?? []);
    // Scratch files of one kind: shown though the scratch folder is hidden, they were asked for
    if (kindFilter) {
      return [...files]
        .filter((p) => inScratch(p) && scratchKind(p) === kindFilter)
        .sort()
        .map((path): Entry => ({ name: baseName(path), path, isDir: false, size: 0 }));
    }
    const universe = new Set<string>([...files, ...gitFiles.filter((f) => f.state === "D").map((f) => f.path), ...marks.pinned]);
    const changed = (path: string) => state.has(path) || untrackedDirs.some((d) => under(path, d));
    const test = (chip: Chip, path: string): boolean => {
      const work = uncommitted.files.get(path);
      if (chip.startsWith("session:")) return !!work?.sessions.includes(chip.slice(8));
      switch (chip) {
        case "changed":
          return changed(path);
        case "new": {
          const f = state.get(path);
          return f ? f.state === "?" || f.state === "A" : untrackedDirs.some((d) => under(path, d));
        }
        case "deleted":
          return state.get(path)?.state === "D";
        case "unviewed":
          return !!work && work.change?.status !== "D" && !reviewed(work.key);
        case "nosession":
          return changed(path) && !work?.sessions.length;
        case "hints":
          return hints.has(path);
        case "flags":
          return !!work?.flags.some((f) => flagOpen(work.repo.path, f));
        case "pinned":
          return marks.pinned.includes(path);
        case "guides":
          return guides.has(path);
        default:
          return true;
      }
    };
    // Or within a group (new or changed), and between the groups (changed and by Limiter): what one
    // usually means (user, 2026-11-21). "Also" is no narrowing
    const groups = CHIP_GROUPS.filter((g) => g !== "also")
      .map((g) => filters.filter((c) => groupOf(c) === g))
      .filter((on) => on.length > 0);
    const passes = (path: string) => groups.every((on) => on.some((chip) => test(chip, path)));
    const kept = [...universe].filter(passes).filter((path) => !(fileSettings.look === "hide" && hiddenWith(path, fileSettings, marks, ignored, also)));
    const found = needle ? search(kept, needle) : kept.sort().slice(0, 300);
    return found.map((path): Entry => ({ name: baseName(path), path, isDir: !files.has(path) && !state.has(path) ? true : !!state.get(path)?.dir, size: 0 }));
  }, [listMode, needle, chips, kindFilter, allFiles, props.git.repos, marks, hints, fileSettings, ignored, uncommitted, reviewed, flagOpen, guides]);
  // Changed on disk recently, or written by an assistant recently; with "keep the dots" every file
  // that is still uncommitted
  const since = Date.now() - RECENT_MS;
  const recentPaths = [
    ...new Set([
      ...Object.keys(recent),
      ...[...props.touched].filter(([, at]) => at > since).map(([path]) => path),
      // Kept: every uncommitted file, whoever wrote it, until the commit (user, 2026-12-06); the dot has the
      // colour of its session when one is known, else the plain one
      ...(fileSettings.keepDots ? props.git.repos.flatMap((repo) => repo.files.filter((f) => f.state !== "D").map((f) => f.path)) : []),
    ]),
  ];
  const contextMenu = useContextMenu();
  const tree: TreeState = {
    ...props,
    listings,
    open,
    recentPaths,
    needle,
    toggle,
    menu: contextMenu.open,
    fileSettings,
    marks,
    setMark,
    also,
    togglePin: (path: string) => setMark("pinned", path, !isPinned(path, marks)),
    hints,
    guides,
    ignored,
    deleted,
    editing,
    setEditing,
    flash,
    revealed,
    fail: setProblem,
    reload: (dir: string) => void load(dir),
    // The marks were moved by the backend: read them again
    followMoves: (moves) => {
      if (moves.length === 0) return;
      rereadMarks();
    },
    openDir: (dir: string) => {
      if (!open.has(dir) && dir) toggle(dir);
    },
    chosen,
    cursor,
    listMode,
    kindFilter,
    choose: (path: string, how: "single" | "toggle" | "range") => choose(path, how),
    leaveList: () => {
      setQuery("");
      setChips(chips.filter((c) => groupOf(c) === "also"));
      setKindFilter(null);
    },
  };
  // The project's top folder: from ⋯ beside the search and from the empty space of the tree
  const createAtTop = (folder: boolean) => {
    tree.leaveList();
    setEditing({ kind: "create", dir: "", folder });
    document.querySelector("[data-file-rows]")?.scrollTo({ top: 0 });
  };
  const failed = (e: unknown) => setProblem(String(e));
  const topItems = (): MenuItem[] => [
    { icon: FilePlus, label: t("New file…"), run: () => createAtTop(false) },
    { icon: FolderPlus, label: t("New folder…"), run: () => createAtTop(true) },
    { icon: ChevronsUpDown, label: t("Expand all"), divider: true, run: () => void expandAll().catch(failed) },
    { icon: ChevronsDownUp, label: t("Collapse all"), run: () => setOpen(new Set()) },
    { icon: FolderSearch, label: t("Show in file manager"), hint: t("top folder"), divider: true, run: () => void openPath("").catch(failed) },
    { icon: SquareTerminal, label: t("Open in terminal"), hint: t("top folder"), run: () => void openTerminalIn("").catch(failed) },
  ];
  const topTitle = props.project?.name ?? t("Files");

  // What the keys move over, top to bottom: the found list, or the tree as far as it is open
  const rows = (): TreeEntry[] => (listMode ? results : treeRows(tree).map(({ row }) => row));
  // Whether a closed folder holds nothing but one folder, only its listing says: those of the folders in
  // sight are read ahead, one step of a chain after the other, until nothing is unread
  const reading = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!fileSettings.compact || listMode) return;
    const unread = treeRows(tree).flatMap(({ unread }) => (unread && !reading.current.has(unread) ? [unread] : []));
    if (unread.length === 0) return;
    unread.forEach((dir) => reading.current.add(dir));
    void Promise.all(unread.map((dir) => readDir(dir).then((entries) => [dir, entries] as const, () => null))).then((read) => {
      unread.forEach((dir) => reading.current.delete(dir));
      const found = read.filter((r) => r !== null);
      if (found.length === 0) return;
      found.forEach(([dir]) => loaded.current.add(dir));
      setListings((current) => ({ ...current, ...Object.fromEntries(found) }));
    });
  }, [listings, open, fileSettings, marks, ignored, deleted, revealed, editing, listMode, props.git.repos]);
  function choose(path: string, how: "single" | "toggle" | "range") {
    setCursor(path);
    if (how === "toggle") {
      const next = new Set(chosen.size ? chosen : props.selected ? [props.selected] : []);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      setChosen(next);
      setAnchor(path);
    } else if (how === "range" && anchor) {
      const list = rows().map((e) => e.path);
      const [a, b] = [list.indexOf(anchor), list.indexOf(path)].sort((x, y) => x - y);
      if (a >= 0) setChosen(new Set(list.slice(a, b + 1)));
    } else {
      setChosen(new Set());
      setAnchor(path);
    }
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (tree.editing) return;
    const list = rows();
    if (!list.length) return;
    const at = Math.max(0, list.findIndex((x) => standsFor(x, cursor)));
    const here = list[at];
    const go = (i: number) => {
      const next = list[Math.max(0, Math.min(list.length - 1, i))];
      if (e.shiftKey) choose(next.path, "range");
      else {
        choose(next.path, "single");
        if (!next.isDir) props.onSelect(next.path);
      }
      requestAnimationFrame(() => document.querySelector(`[data-tree-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: "nearest" }));
    };
    const handled = () => e.preventDefault();
    if (e.key === "ArrowDown") (handled(), go(cursor ? at + 1 : 0));
    else if (e.key === "ArrowUp") (handled(), go(at - 1));
    else if (e.key === "Home") (handled(), go(0));
    else if (e.key === "End") (handled(), go(list.length - 1));
    else if (e.key === "ArrowRight" && here.isDir && !listMode) {
      handled();
      if (!open.has(here.path)) toggle(here.path);
      else go(at + 1);
    } else if (e.key === "ArrowLeft" && !listMode) {
      handled();
      if (here.isDir && open.has(here.path)) toggle(here.path);
      else {
        const parent = parentOf(topOf(here));
        if (parent) go(list.findIndex((x) => x.path === parent));
      }
    } else if (e.key === "Enter") {
      handled();
      if (here.isDir) (listMode ? revealFromList(here.path) : toggle(here.path));
      else openAs(here.path, e.ctrlKey || e.metaKey ? "edit" : "view");
    } else if (e.key === " ") {
      // Pins or unpins (docs/ENTSCHLACKEN.md 3); several chosen all go the way of the first
      handled();
      const targets = chosen.size ? list.filter((x) => chosen.has(x.path)) : [here];
      const on = !isPinned(targets[0].path, marks);
      targets.forEach((x) => setMark("pinned", x.path, on));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      // The reference for the AI of what is chosen, not the text (user, 2026-12-07); with Shift the
      // open @ai comments come along. Only a choice counts, not the row under the pointer
      const targets = chosen.size ? list.filter((x) => chosen.has(x.path)) : list.filter((x) => x.path === props.selected);
      if (!targets.length || window.getSelection()?.toString()) return;
      handled();
      const text = e.shiftKey
        ? targets.map((x) => commentsReference(x.path, x.isDir, openHintsOf(x.path, x.isDir))).join("\n\n")
        : filesReference(targets);
      void navigator.clipboard.writeText(text).then(() => {
        // The row lights up briefly: the copy happened, and of what
        const shown = targets[0].path;
        setFlash(shown);
        setTimeout(() => setFlash((f) => (f === shown ? null : f)), 700);
      });
    } else if (e.key === "F2" && !chosen.size) {
      // As in every file manager (user, 2026-12-05); one at a time, renaming several has no meaning here
      handled();
      tree.setEditing({ kind: "rename", path: here.path });
    } else if (e.key === "Escape") {
      // First the several chosen, then the choice: the card shows the overview
      if (chosen.size) setChosen(new Set());
      else props.onClearSelection();
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      handled();
      const row = document.querySelector(`[data-tree-path="${CSS.escape(here.path)}"]`)?.getBoundingClientRect();
      const fake = { clientX: (row?.x ?? 0) + 40, clientY: (row?.bottom ?? 0) - 4, preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent;
      contextMenu.open(fake, here.path, chosen.size > 1 ? manyMenu([...chosen], tree) : entryMenu(here, tree));
    }
  };
  const revealFromList = (path: string) => {
    tree.leaveList();
    setTimeout(() => revealInTree(path), 50);
  };
  const [rootDrop, setRootDrop] = useState(false);
  // Files dropped on a folder of the tree, from a file manager or from the tree itself (its drag runs
  // as the files): copied or moved as the drag says (`overMode`)
  const treeNow = useRef(tree);
  treeNow.current = tree;
  // A drag of the tree as files is over: its rows are no longer what is dragged
  useEffect(
    () =>
      onDragOutEnded(() => {
        draggingOut = false;
        dragged = [];
      }),
    [],
  );
  useEffect(
    () =>
      onFilesDropped((paths) => {
        const dir = overDir;
        overDir = null;
        if (dir === null || !paths.length || Date.now() - tookInPage < 1000) return;
        const tree = treeNow.current;
        setRootDrop(false);
        pathDrop(paths, dir, overMode)
          .then(({ moved, added }) => {
            [...new Set([...moved.map(([from]) => parentOf(from)), dir])].forEach(tree.reload);
            if (moved.length) tree.followMoves(moved);
            const first = moved[0]?.[1] ?? added[0];
            if (first) setTimeout(() => revealInTree(first), 50);
          })
          .catch((e) => tree.fail(String(e)));
      }),
    [],
  );
  // Every row's tools at one place (docs/ZEILENWERKZEUGE.md)
  const signsList = useAlignedSigns<HTMLDivElement>();

  return (
    <aside data-tour="files" className="zone-files flex min-h-0 min-w-0 flex-col border-r border-line bg-panel">
      {/* As high as the headers beside it. The project and the menus are in the project list at the left */}
      <header className="zone-tabs @container/files-head flex h-11 shrink-0 items-center gap-2 border-b border-line bg-panel pr-1.5 pl-3">
        <FolderTree className="size-4 text-slate-500" />
        <span className="shrink-0 font-medium text-slate-300">{t("Files")}</span>
      </header>

      {/* A toolbar under the header, as the sessions column has one (user, 2026-12-03): new at the left,
          git in the middle (branch with its actions, and the log of its commands), folding the tree at
          the right. The search, the file manager and the terminal are at the foot */}
      <div className={`@container/files-bar flex ${BAR_HEIGHT} shrink-0 items-center gap-1 border-b border-line px-1.5`}>
        <span className="flex flex-1 items-center gap-0.5">
          <BarTool icon={FilePlus} label={t("New file…")} onClick={() => createAtTop(false)} />
          <BarTool icon={FolderPlus} label={t("New folder…")} onClick={() => createAtTop(true)} />
        </span>
        <GitGroup git={props.git} onRepoActions={props.onRepoActions} logOpen={props.logOpen} onToggleLog={props.onToggleLog} />
        <span className="flex flex-1 items-center justify-end gap-0.5">
          <BarTool icon={ChevronsUpDown} label={t("Expand all")} onClick={() => void expandAll().catch(failed)} />
          <BarTool icon={ChevronsDownUp} label={t("Collapse all")} onClick={() => setOpen(new Set())} />
        </span>
      </div>

      {!listMode && !error && <PinnedGroup tree={tree} load={load} loaded={loaded.current} />}

      <div
        className={`min-h-0 flex-1 overflow-y-auto py-2 pr-3 pl-1 outline-none ${rootDrop ? "ring-1 ring-ai ring-inset" : ""}`}
        ref={signsList}
        role="tree"
        aria-multiselectable
        data-file-rows
        tabIndex={0}
        onKeyDown={onKey}
        // A scratch file or an entry of the tree dropped here, not on a folder: into the project root
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(SCRATCH_DRAG) && !treeTakes(e, "") && !takesFiles(e, "")) return;
          e.preventDefault();
          overDir = "";
          overMode = modeOf(e, !takesFiles(e, ""));
          e.dataTransfer.dropEffect = overMode;
          setRootDrop(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setRootDrop(false)}
        onDrop={(e) => {
          if (e.dataTransfer.types.includes(SCRATCH_DRAG)) {
            e.preventDefault();
            setRootDrop(false);
            void moveIntoProject(e.dataTransfer.getData(SCRATCH_DRAG), "");
          } else if (treeTakes(e, "")) {
            e.preventDefault();
            setRootDrop(false);
            tookInPage = Date.now();
            moveInTree(JSON.parse(e.dataTransfer.getData(TREE_DRAG)) as string[], "", tree);
          }
        }}
        // The empty space below the entries stands for the top folder (a row opens its own menu)
        onContextMenu={(e) => !(e.target instanceof HTMLInputElement) && contextMenu.open(e, topTitle, topItems())}
      >
        {problem && (
          <p className="selectable mx-1 mb-1 flex items-start gap-2 rounded-md bg-problem/10 px-2 py-1 text-[12px] text-problem">
            <span className="flex-1">{problem}</span>
            <button type="button" aria-label={t("Close")} onClick={() => setProblem(null)} className="text-slate-400 hover:text-slate-100">
              ×
            </button>
          </p>
        )}
        {error ? (
          <p className="selectable px-2 text-problem">{error}</p>
        ) : listMode ? (
          <>
            {results.map((entry) => (
              <Row key={entry.path} entry={entry} depth={0} tree={tree} flat />
            ))}
            {allFiles && results.length === 0 && <p className="px-2 text-[12px] text-slate-500">{t("Nothing found.")}</p>}
            {results.length >= 300 && <p className="px-2 pt-1 text-[11px] text-slate-500">{t("The first 300; type more to narrow it down.")}</p>}
          </>
        ) : (
          <>
            <Rows dir="" depth={0} tree={tree} />
          </>
        )}
        {contextMenu.element}
      </div>

      <FileCard
        path={props.selected}
        git={props.git}
        projectName={topTitle}
        pinned={marks.pinned}
        onPin={(path, on) => setMark("pinned", path, on)}
        onMore={(e, path) => {
          const entry: Entry = { path, name: baseName(path), isDir: false, size: 0 };
          contextMenu.open(e, "", entryMenu(entry, tree));
        }}
        onClear={props.onClearSelection}
      />

      {(filters.length > 0 || kindFilter) && (
        <div className="border-t border-line px-2 pb-1.5">
          <ActiveFilters chips={filters} onChange={setChips} />
          {kindFilter && (
            <div className="mt-1.5 flex">
              <button
                type="button"
                onClick={() => setKindFilter(null)}
                title={t("Back to the tree")}
                className="flex items-center gap-1 rounded-full border border-ai/60 bg-ai/15 px-2 py-0.5 text-[11px] text-slate-100 hover:bg-ai/25"
              >
                {t("Scratch folder: {kind}", { kind: t(KIND_LABEL[kindFilter]) })} <span className="text-slate-400">×</span>
              </button>
            </div>
          )}
        </div>
      )}
      {/* At the foot (user, 2026-12-03): the file list's quick settings, the search in the middle, the top
          folder in the file manager and the terminal */}
      <FilesFoot
        left={<FileQuickSettings settings={fileSettings} onChange={changeFileSettings} />}
        right={
          <>
            <BarTool icon={FolderSearch} label={`${t("Show in file manager")} (${t("top folder")})`} onClick={() => void openPath("").catch(failed)} />
            <BarTool icon={SquareTerminal} label={`${t("Open in terminal")} (${t("top folder")})`} onClick={() => void openTerminalIn("").catch(failed)} />
          </>
        }
      >
        <label className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-base px-2 focus-within:border-ai">
          <Search className="size-3.5 text-slate-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              // Down into the found list, to go on with the keys
              if (e.key === "ArrowDown") {
                e.preventDefault();
                (document.querySelector("[data-file-rows]") as HTMLElement | null)?.focus();
              }
            }}
            placeholder={t("Search the project")}
            className="w-full bg-transparent text-slate-200 outline-none placeholder:text-slate-600"
          />
          {query && (
            <button type="button" aria-label={t("Clear the search")} onClick={() => setQuery("")} className="text-slate-500 hover:text-slate-200">
              ×
            </button>
          )}
          <FilterButton chips={filters} onChange={setChips} />
        </label>
      </FilesFoot>
    </aside>
  );
});

const KIND_LABEL: Record<ScratchKind, string> = { draft: "drafts", image: "images", script: "scripts", data: "data files", backup: "backups", other: "other files" };

/** A name being typed in the tree: a new one for a file or folder, or a new file or folder. */
type Editing = { kind: "rename"; path: string } | { kind: "create"; dir: string; folder: boolean };

interface TreeState extends Props {
  listings: Listings;
  open: Set<string>;
  recentPaths: string[];
  /** Lower-case filter text, empty for none */
  needle: string;
  toggle: (dir: string) => void;
  menu: ReturnType<typeof useContextMenu>["open"];
  fileSettings: FileSettings;
  marks: FileMarks;
  setMark: (kind: FileMarkKind, path: string, on: boolean) => void;
  /** "Also" in the filters: hidden things shown as any other */
  also: { hidden: boolean; ignored: boolean };
  togglePin: (path: string) => void;
  /** Path → number of @ai hints */
  hints: Map<string, number>;
  /** Guide files (instructions, README, TODO, ROADMAP) and their role */
  guides: Map<string, GuideRole>;
  ignored: string[];
  deleted: string[];
  editing: Editing | null;
  setEditing: (editing: Editing | null) => void;
  /** Just shown by "Show in tree": lights up */
  flash: string | null;
  /** Shown last by "Show in tree": in the tree even when hidden */
  revealed: string | null;
  fail: (message: string) => void;
  reload: (dir: string) => void;
  /** Files and folders moved or renamed: what hangs on their path goes along */
  followMoves: (moves: [from: string, to: string][]) => void;
  openDir: (dir: string) => void;
  /** Chosen with Ctrl/Shift; empty: only `selected` */
  chosen: Set<string>;
  cursor: string | null;
  /** A search or a chip: the flat list is shown */
  listMode: boolean;
  /** The scratch files of one kind are shown: asked for, so not faded though the folder is hidden */
  kindFilter: ScratchKind | null;
  choose: (path: string, how: "single" | "toggle" | "range") => void;
  leaveList: () => void;
}

/** With a filter: files that match, and folders with a match somewhere in what is loaded. */
function matches(entry: Entry, tree: TreeState): boolean {
  if (!tree.needle) return true;
  if (!entry.isDir) return entry.name.toLowerCase().includes(tree.needle);
  return (tree.listings[entry.path] ?? []).some((child) => matches(child, tree));
}

function Rows({ dir, depth, tree }: { dir: string; depth: number; tree: TreeState }) {
  const entries = tree.listings[dir];
  if (!entries) return null;
  if (entries.length === 0 && depth > 0) {
    return (
      <div style={{ paddingLeft: 26 + depth * 14 }} className="h-[26px] text-slate-500 italic">
        {t("empty")}
      </div>
    );
  }
  const ghosts = tree.needle ? [] : tree.deleted.filter((path) => parentOf(path) === dir && !entries.some((e) => e.path === path));
  // In the top folder the guide files stand first, above the folders, in the order of their roles:
  // they are what one opens most when working with the AI (U8.2)
  const order = [...tree.guides.keys()];
  const sorted = dir === "" && order.length > 0 ? [...entries.filter((e) => tree.guides.has(e.path)).sort((a, b) => order.indexOf(a.path) - order.indexOf(b.path)), ...entries.filter((e) => !tree.guides.has(e.path))] : entries;
  const creating = tree.editing?.kind === "create" && tree.editing.dir === dir ? tree.editing : null;
  return (
    <>
      {creating && <NewRow dir={dir} folder={creating.folder} depth={depth} tree={tree} />}
      {sorted
        .filter((entry) => matches(entry, tree))
        .filter((entry) => inSight(entry.path, tree))
        .map((entry) => (
          <Row key={entry.path} entry={joined(entry, tree).row} depth={depth} tree={tree} />
        ))}
      {ghosts.map((path) => (
        <GhostRow key={path} path={path} depth={depth} tree={tree} />
      ))}
    </>
  );
}

/** Hidden, unless "Also" in the filters lets it in. */
function hiddenWith(path: string, settings: FileSettings, marks: FileMarks, ignored: string[], also: { hidden: boolean; ignored: boolean }) {
  const why = hiddenBy(path, settings, marks, ignored);
  if (why === "git" && also.ignored) return null;
  if ((why === "mark" || why === "default") && also.hidden) return null;
  return why;
}
const hiddenOf = (path: string, tree: TreeState) => hiddenWith(path, tree.fileSettings, tree.marks, tree.ignored, tree.also);

/** Hidden and set to "do not show": gone, unless "Show in tree" asks for it or something in it. */
const inSight = (path: string, tree: TreeState) =>
  !(tree.fileSettings.look === "hide" && hiddenOf(path, tree) && !(tree.revealed && under(tree.revealed, path)));

/** An entry as its row of the tree: with "compact", folders that hold nothing but one folder are joined. */
function joined(entry: Entry, tree: TreeState): ReturnType<typeof compactRow> {
  if (!tree.fileSettings.compact) return { row: entry };
  return compactRow(entry, {
    shown: (dir) => tree.listings[dir]?.filter((e) => inSight(e.path, tree)),
    // Also when a filter lets hidden things in: else all of node_modules would be read ahead
    hidden: (path) => hiddenBy(path, tree.fileSettings, tree.marks, tree.ignored) !== null,
    // What has a sign or a row of its own inside: a pin, a repository, a deleted file, a name being typed
    ends: (path) =>
      isPinned(path, tree.marks) ||
      tree.git.repoAt.has(path) ||
      tree.deleted.some((gone) => parentOf(gone) === path) ||
      (tree.editing?.kind === "create" && tree.editing.dir === path),
  });
}

/** The rows of the tree as far as it is open, top to bottom. */
function treeRows(tree: TreeState): ReturnType<typeof compactRow>[] {
  const out: ReturnType<typeof compactRow>[] = [];
  const walk = (dir: string) => {
    for (const entry of tree.listings[dir] ?? []) {
      if (!inSight(entry.path, tree)) continue;
      const found = joined(entry, tree);
      out.push(found);
      if (found.row.isDir && tree.open.has(found.row.path)) walk(found.row.path);
    }
  };
  walk("");
  return out;
}

/**
 * One entry of the tree, of the found list (`flat`) or of the pinned group (`pin`: a click shows it in
 * the tree instead of opening it here). The file row of docs/ENTSCHLACKEN.md 3 (`FileLine.tsx`).
 */
function Row({ entry, depth, tree, flat = false, pin = false }: { entry: TreeEntry; depth: number; tree: TreeState; flat?: boolean; pin?: boolean }) {
  const marks = useSessionMarks();
  const facts = useFileFacts(entry.path, entry.isDir);
  // The session that wrote here: its colour on the dot; hovered in the list, its files stand out
  const hovered = useHoveredSession();
  const writer = marks.writer(entry.path, entry.isDir, hovered);
  const dot = marks.of(writer)?.color;
  const faded = hovered !== null && writer !== hovered;
  const isOpen = !flat && !pin && entry.isDir && tree.open.has(entry.path);
  const isSelected = !pin && (tree.chosen.size > 0 ? tree.chosen.has(entry.path) : tree.selected === entry.path);
  const isCursor = !pin && standsFor(entry, tree.cursor);
  // Open folders too: a file deep inside would otherwise leave no trace on the folders above it (user, 2026-12-06)
  const recentInside = entry.isDir ? tree.recentPaths.filter((path) => path.startsWith(`${entry.path}/`)).length : 0;
  const changed = entry.isDir ? recentInside > 0 : tree.recentPaths.includes(entry.path);
  const repo = entry.isDir ? tree.git.repoAt.get(entry.path) : undefined;
  // Git names a new folder once, at its top: that may be one joined into this row
  const state = [entry.path, ...(entry.chain ?? [])].map(tree.git.stateOf).find(Boolean);
  // A plain folder has no symbol of its own: while closed, its name says that changes lie inside
  const inside = entry.isDir && !repo && !state && !isOpen ? tree.git.changesIn(entry.path) : 0;
  const guide = entry.isDir ? undefined : tree.guides.get(entry.path);
  const Icon = repo ? (repo.worktreeOf ? GitFork : FolderGit2) : entry.isDir ? (isOpen ? FolderOpen : Folder) : guide ? GUIDE_ROLES[guide].icon : iconFor(entry.name);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  // A scratch file can be dropped on a folder of the project, to move it in there
  const [dropping, setDropping] = useState(false);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  // An entry of the tree goes into a folder, or dropped on a file into that file's folder
  const dropDir = entry.isDir ? entry.path : flat ? null : parentOf(entry.path);
  const takes = (e: DragEvent) =>
    (entry.isDir && !inScratch(entry.path) && e.dataTransfer.types.includes(SCRATCH_DRAG)) ||
    (dropDir !== null && (treeTakes(e, dropDir) || takesFiles(e, dropDir)));
  const leave = () => {
    clearTimeout(opening.current);
    setDropping(false);
  };
  const hidden = (tree.kindFilter && flat) || pin ? null : hiddenOf(entry.path, tree);
  // Build entry points and main folders stand out by rule (user, 2026-12-03); guide files have their sign
  const bright = !guide && standsOut(topOf(entry), entry.isDir, tree.git.repos.map((r) => r.path));
  const pinned = isPinned(entry.path, tree.marks);
  const flashing = !pin && standsFor(entry, tree.flash);
  const renaming = !pin && tree.editing?.kind === "rename" && tree.editing.path === entry.path;
  const shownFacts = tree.fileSettings.hints ? facts : { ...facts, hints: 0, hintCount: { open: 0, total: 0 } };

  return (
    <>
      <div
        role="treeitem"
        aria-selected={isSelected}
        aria-expanded={entry.isDir ? isOpen : undefined}
        draggable={!pin}
        onDragStart={(e) => {
          // Onto a folder of the tree it moves there; a row of several chosen takes them all along
          dragged = tree.chosen.size > 1 && tree.chosen.has(entry.path) ? [...tree.chosen] : [entry.path];
          // The files themselves, as a file manager drags them: the drag of the page would reach Nemo
          // as a link and Teams as nothing (`dragout.rs`, user 2026-12-08). Inside the tree it comes
          // back as a drop of files, which moves them (`path_drop`)
          if (live) {
            e.preventDefault();
            draggingOut = true;
            void dragOut(dragged).catch((err) => {
              draggingOut = false;
              dragged = [];
              tree.fail(String(err));
            });
            return;
          }
          e.dataTransfer.setData(TREE_DRAG, JSON.stringify(dragged));
          // The preview keeps the drag of the page, with the files for other programs as well as it can
          if (tree.project) {
            const full = dragged.map((path) => `${tree.project!.path}/${path}`);
            e.dataTransfer.setData("text/uri-list", full.map(fileUri).join("\r\n"));
            e.dataTransfer.setData("text/plain", full.join("\n"));
          }
          e.dataTransfer.effectAllowed = "copyMove";
        }}
        onDragEnd={() => (dragged = [])}
        onDragOver={(e) => {
          // A row that does not take an entry of the tree (itself, its own place) is no way through
          // to the empty space below, which would move it to the top
          if (!takes(e)) return void (e.dataTransfer.types.includes(TREE_DRAG) && e.stopPropagation());
          e.preventDefault();
          e.stopPropagation();
          overDir = dropDir;
          overMode = modeOf(e, !takesFiles(e, dropDir ?? ""));
          e.dataTransfer.dropEffect = overMode;
          if (!dropping && entry.isDir) {
            setDropping(true);
            // Resting on a closed folder opens it, to get deeper while dragging
            if (!isOpen) opening.current = setTimeout(() => tree.toggle(entry.path), 700);
          }
        }}
        onDragLeave={leave}
        onDrop={(e) => {
          if (!takes(e)) return void (e.dataTransfer.types.includes(TREE_DRAG) && e.stopPropagation());
          e.preventDefault();
          e.stopPropagation();
          leave();
          if (e.dataTransfer.types.includes(SCRATCH_DRAG)) void moveIntoProject(e.dataTransfer.getData(SCRATCH_DRAG), entry.path);
          else if (dropDir !== null && e.dataTransfer.types.includes(TREE_DRAG)) {
            tookInPage = Date.now();
            moveInTree(JSON.parse(e.dataTransfer.getData(TREE_DRAG)) as string[], dropDir, tree);
          }
        }}
        onClick={(e) => {
          // In the pinned group: the entry is chosen in the tree, folders open on the way
          if (pin) {
            tree.leaveList();
            // A folder shows what it holds
            if (entry.isDir) tree.openDir(entry.path);
            else tree.onSelect(entry.path);
            return void setTimeout(() => revealInTree(entry.path), 50);
          }
          if (e.ctrlKey || e.metaKey) return tree.choose(entry.path, "toggle");
          if (e.shiftKey) return tree.choose(entry.path, "range");
          tree.choose(entry.path, "single");
          if (entry.isDir) {
            if (flat) {
              tree.leaveList();
              setTimeout(() => revealInTree(entry.path), 50);
            } else tree.toggle(entry.path);
          } else tree.onSelect(entry.path);
        }}
        onDoubleClick={() => !entry.isDir && openAs(entry.path, "view")}
        // Middle button: edit. Its press would otherwise start the scrolling mode
        onMouseDown={(e) => e.button === 1 && !entry.isDir && e.preventDefault()}
        onAuxClick={(e) => e.button === 1 && !entry.isDir && openAs(entry.path, "edit")}
        onContextMenu={(e) =>
          !pin && tree.chosen.size > 1 && tree.chosen.has(entry.path)
            ? tree.menu(e, plural(tree.chosen.size, "entry"), manyMenu([...tree.chosen], tree))
            : tree.menu(e, "", entryMenu(entry, tree))
        }
        data-tree-path={pin ? undefined : entry.path}
        style={{ paddingLeft: 6 + depth * 14 }}
        className={`group relative flex h-[26px] cursor-default items-center gap-1.5 rounded-md pr-1.5 transition-opacity ${
          dropping
            ? "bg-ai/20 ring-1 ring-ai"
            : flashing
              ? "bg-ai/20 ring-1 ring-ai"
              : isSelected
                ? "bg-ai/25 text-slate-50"
                : "hover:bg-raised"
        } ${faded || hidden ? "[&>*:not(:last-child)]:opacity-45 [&>:last-child>*:not([data-tools])]:opacity-45" : ""} ${isCursor ? "[[data-file-rows]:focus-visible_&]:ring-1 [[data-file-rows]:focus-visible_&]:ring-slate-400" : ""}`}
        title={
          pin
            ? `${entry.path} · ${t("Click: show it in the tree")}`
            : entry.path === ".scratch"
            ? t("Drafts and scratch files of AI sessions; Git ignores it. See the Workbench view.")
            : entry.isDir
              ? undefined
              : t("Double-click: view · middle click: edit · right click: more")
        }
      >
        {/* Pinned folders do not open here, so no chevron: a click goes to the folder in the tree */}
        {entry.isDir && !pin ? (
          <Chevron className="size-3.5 shrink-0 text-slate-500" />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <span className="relative flex shrink-0">
          <Icon className={`size-4 shrink-0 ${entry.isDir ? (bright ? "text-slate-100" : "text-slate-300") : guide ? "text-ai" : bright ? "text-slate-300" : "text-slate-500"}`} />
          {/* Changed just now: a dot at the lower right of the entry's icon, not among the signs (user, 2026-12-06) */}
          {changed && (
            <ChangedBy
              className="absolute right-0 bottom-0 flex"
              sessions={facts.sessions}
              says={`${entry.isDir ? t("Changed on disk just now, somewhere inside") : t("Changed on disk just now")}${entry.isDir ? ` (${plural(recentInside, "changed file")})` : ""}`}
            >
              <span className="ai-dot" style={{ ...(dot ? ({ "--dot": dot } as CSSProperties) : {}), ...(entry.isDir ? folderDot(recentInside) : {}) }} />
            </ChangedBy>
          )}
        </span>
        {/* Folders joined into this row, before the name: they give way first when it is narrow. Each keeps
            its path, so "Show in tree" finds it here */}
        {entry.chain && (
          <span className={`-mr-1.5 min-w-0 shrink-[999] truncate ${bright ? "text-slate-300" : "text-slate-400"}`}>
            {entry.chain.map((path) => (
              <span key={path} data-tree-path={path}>
                {baseName(path)}/
              </span>
            ))}
          </span>
        )}
        {renaming ? (
          <NameInput
            initial={entry.name}
            onCancel={() => tree.setEditing(null)}
            onDone={(name) => {
              tree.setEditing(null);
              if (name === entry.name) return;
              const parent = parentOf(entry.path);
              pathRename(entry.path, name)
                .then((to) => {
                  tree.reload(parent);
                  tree.followMoves([[entry.path, to]]);
                })
                .catch((e) => tree.fail(String(e)));
            }}
          />
        ) : entry.isDir ? (
          <Tooltip content={<FolderCard entry={entry} tree={tree} inside={tree.git.changesIn(entry.path)} hidden={hidden} pinned={pinned} />} className="min-w-0">
            <span className={`block truncate ${inside ? "text-changed" : ""} ${bright ? "font-semibold text-slate-50" : ""}`}>{entry.name}</span>
          </Tooltip>
        ) : (
          <span
            className={`truncate ${bright ? "font-semibold text-slate-50" : ""}`}
            title={guide ? `${GUIDE_ROLES[guide].label()}: ${GUIDE_ROLES[guide].says()}` : hidden ? hiddenWhy(hidden) : undefined}
          >
            {entry.name}
          </span>
        )}
        {flat && entry.path.includes("/") && <span className="truncate text-[11px] text-slate-500">{entry.path.slice(0, entry.path.lastIndexOf("/"))}</span>}
        {inside > 0 && (
          <span className="shrink-0 text-[11px] text-changed" title={t("{changes} inside", { changes: plural(inside, "uncommitted change") })}>
            {inside}
          </span>
        )}
        {/* The tools at the left edge of the signs, over the end of the name: at the same place in every row,
            never over a sign, so the pin, the circle and their tooltips stay in reach (docs/ZEILENWERKZEUGE.md).
            No "⋯": the right mouse button opens the same menu (user, 2026-12-03) */}
        <SignsWithTools className="gap-1.5" aligned={!repo} tools={renaming ? undefined : <TreeTools path={entry.path} isDir={entry.isDir} pinned={pinned} onPin={() => tree.setMark("pinned", entry.path, !pinned)} />}>
          {repo && <RepoBadge repo={repo} tree={tree} />}
          {/* In the group "Pinned" every row has its pin: there it stands rightmost, as what is always there
              stands right of what only sometimes is (user, 2026-12-05) */}
          <SignPlace kind="pin">{pinned && !pin && !flat && <PinMark onUnpin={() => tree.setMark("pinned", entry.path, false)} />}</SignPlace>
          {/* Closed folders tell who changed something inside; open ones leave it to their files */}
          <FileSigns facts={(entry.isDir && isOpen) || !tree.fileSettings.sessionMarks ? { ...shownFacts, sessions: [] } : shownFacts} />
          <SignPlace kind="state">
            {state && (
              <ChangedBy className="flex" sessions={facts.sessions} says={entry.isDir && state === "?" ? t("New folder: nothing in it is in Git yet") : t(stateMeaning[state])}>
                <span className={`w-3 text-center font-mono text-[11px] ${stateColor[state]}`}>{stateSymbol(state)}</span>
              </ChangedBy>
            )}
          </SignPlace>
          <span className="grid w-4 shrink-0 place-items-center">{facts.work && facts.work.change?.status !== "D" && <ViewedCircle work={facts.work} />}</span>
          {pin && <PinMark onUnpin={() => tree.setMark("pinned", entry.path, false)} />}
        </SignsWithTools>
      </div>
      {isOpen && <Rows dir={entry.path} depth={depth + 1} tree={tree} />}
    </>
  );
}

const hiddenWhy = (why: ReturnType<typeof hiddenBy>) =>
  why === "git" ? t("Hidden: git ignores it") : why === "default" ? t("Hidden in every project (Settings)") : t("Hidden by you");

/**
 * Everything one can do with a file or folder, in groups: where it lies (path, name, trash), opening
 * a file, what it is to CodeDeck (pinned, guide file, hidden), for a folder something new in it and
 * opening it as a project. The right mouse button and ⋯.
 */
function entryMenu(entry: Entry, tree: TreeState): MenuItem[] {
  const path = entry.path;
  const report = (e: unknown) => tree.fail(String(e));
  const absolute = tree.project ? (path ? `${tree.project.path}/${path}` : tree.project.path) : path;
  const why = hiddenBy(path, tree.fileSettings, tree.marks, tree.ignored);
  const pinned = isPinned(path, tree.marks);
  const state = tree.git.stateOf(path);
  // Where it lies: path, name, trash; first for a folder, after opening for a file (user, 2026-11-21)
  const place: MenuItem[] = [
    ...(tree.listMode
      ? [
          {
            icon: LocateFixed,
            label: t("Show in tree"),
            run: () => {
              tree.leaveList();
              setTimeout(() => revealInTree(path), 50);
            },
          },
        ]
      : []),
    {
      icon: FolderSearch,
      label: t("Path"),
      run: () => {},
      inline: true,
      more: async () => ({
        title: path || absolute,
        items: [
          { icon: Copy, label: t("Copy the path in the project"), hint: path, disabled: !path, run: () => void navigator.clipboard.writeText(path) },
          { icon: Copy, label: t("Copy the full path"), run: () => void navigator.clipboard.writeText(absolute) },
          {
            icon: FolderSearch,
            label: t("Open in file manager"),
            divider: true,
            run: () => void (entry.isDir ? openPath(path) : showInFileManager(path)).catch(report),
          },
          { icon: SquareTerminal, label: t("Open in terminal"), hint: entry.isDir ? undefined : t("its folder"), run: () => void openTerminalIn(path).catch(report) },
        ],
      }),
    },
    { icon: Pencil, label: t("Rename…"), hint: "F2", disabled: !path, run: () => tree.setEditing({ kind: "rename", path }) },
    entry.isDir
      ? {
          icon: Trash2,
          label: t("Move to trash"),
          disabled: !path,
          run: () => {},
          // A folder takes everything in it along: asked once more, in the menu itself
          more: async () => ({
            title: t("{folder} with everything in it into the trash?", { folder: entry.name }),
            items: [
              { icon: Trash2, label: t("Yes, into the trash"), run: () => void pathTrash([path]).catch(report) },
              { label: t("Cancel"), run: () => {} },
            ],
          }),
        }
      : { icon: Trash2, label: t("Move to trash"), hint: t("can be brought back"), run: () => void pathTrash([path]).catch(report) },
  ];
  // A file: opening it comes first
  const items: MenuItem[] = [];
  if (!entry.isDir) {
    // View and Edit are the hover tools and the double and middle click; only the choice of a program stays here (user, 2026-12-06)
    const [, , viewWith, editWith] = pathItems(path, false);
    items.push(viewWith, editWith);
    if (state && state !== "D") {
      items.push({
        icon: FileDiff,
        label: t("Show the change"),
        hint: t("in Changes"),
        run: () => {
          tree.onSelect(path);
          openView("changes");
        },
      });
    }
  }
  // Where it lies, then what goes to an AI (user, 2026-12-03), then renaming and the trash
  const at = place.findIndex((item) => item.label === t("Rename…"));
  const forAI: MenuItem[] = [
    { icon: Quote, ai: true, label: t("Copy reference for the AI"), divider: true, run: () => void navigator.clipboard.writeText(fileReference(path, entry.isDir)) },
    // With the open @ai comments in it, for a folder those of everything inside (T28)
    ...(openHintsOf(path, entry.isDir).length > 0
      ? [{ icon: Quote, ai: true, label: t("Copy reference with comments"), hint: plural(openHintsOf(path, entry.isDir).length, "open @ai comment"), run: () => void navigator.clipboard.writeText(commentsReference(path, entry.isDir, openHintsOf(path, entry.isDir))) }]
      : []),
    { icon: ScanSearch, ai: true, label: t("Second opinion…"), hint: t("only reading"), run: () => askReview({ kind: "files", paths: [{ path, dir: entry.isDir }] }) },
    ...(entry.isDir ? [] : [{ icon: Forward, ai: true, label: t("Pass on to…"), hint: t("a new session"), run: () => askPassOn(path) }]),
  ];
  items.push(
    ...place.slice(0, at).map((item, i) => (i === 0 ? { ...item, divider: true } : item)),
    ...forAI,
    ...place.slice(at).map((item, i) => (i === 0 ? { ...item, divider: true } : item)),
  );
  // What it is to CodeDeck
  items.push(
    { divider: true, icon: pinned ? PinOff : Pin, label: pinned ? t("Unpin") : t("Pin"), hint: t("Space"), run: () => tree.setMark("pinned", path, !pinned) },
    why
      ? { icon: Eye, label: t("Show again"), hint: hiddenWhy(why), run: () => (why === "mark" ? tree.setMark("hidden", path, false) : tree.setMark("shown", path, true)) }
      : { icon: EyeOff, label: t("Hide"), run: () => tree.setMark("hidden", path, true) },
  );
  // A folder: something new in it, then as a project of its own, at the end
  if (entry.isDir && tree.project) {
    const open = (newWindow: boolean) => void tree.onOpenProject(absolute, newWindow).catch(() => {});
    items.push(
      {
        icon: FilePlus,
        label: t("New file…"),
        divider: true,
        run: () => {
          tree.openDir(path);
          tree.setEditing({ kind: "create", dir: path, folder: false });
        },
      },
      {
        icon: FolderPlus,
        label: t("New folder…"),
        run: () => {
          tree.openDir(path);
          tree.setEditing({ kind: "create", dir: path, folder: true });
        },
      },
      { icon: FolderInput, label: t("Open as project"), divider: true, run: () => open(false) },
      { icon: AppWindow, label: t("Open as project in a new window"), run: () => open(true) },
    );
  }
  return items;
}

/** For several chosen entries at once: attach, mark, hide, copy their paths, trash (asked first). */
function manyMenu(paths: string[], tree: TreeState): MenuItem[] {
  const report = (e: unknown) => tree.fail(String(e));
  const absolute = (path: string) => (tree.project ? `${tree.project.path}/${path}` : path);
  const entries = paths.map((path): Entry => ({ path, name: baseName(path), isDir: !!tree.listings[path], size: 0 }));
  return [
    { icon: Quote, ai: true, label: t("Copy reference for the AI"), run: () => void navigator.clipboard.writeText(filesReference(entries)) },
    { icon: ScanSearch, ai: true, label: t("Second opinion…"), hint: t("only reading"), run: () => askReview({ kind: "files", paths: entries.map((e) => ({ path: e.path, dir: e.isDir })) }) },
    { icon: Pin, divider: true, label: t("Pin"), run: () => paths.forEach((path) => tree.setMark("pinned", path, true)) },
    { icon: EyeOff, label: t("Hide"), run: () => paths.forEach((path) => tree.setMark("hidden", path, true)) },
    { icon: Copy, label: t("Copy the paths in the project"), divider: true, run: () => void navigator.clipboard.writeText(paths.join("\n")) },
    { icon: Copy, label: t("Copy the full paths"), run: () => void navigator.clipboard.writeText(paths.map(absolute).join("\n")) },
    {
      icon: Trash2,
      label: t("Move to trash"),
      divider: true,
      run: () => {},
      more: async () => ({
        title: t("{entries} into the trash?", { entries: plural(paths.length, "entry") }),
        items: [
          { icon: Trash2, label: t("Yes, into the trash"), run: () => void pathTrash(paths).catch(report) },
          { label: t("Cancel"), run: () => {} },
        ],
      }),
    },
  ];
}

/**
 * The pinned files and folders on top of the tree (docs/ENTSCHLACKEN.md 3): at most five, the rest
 * behind "+ n more", so the tree keeps its room. A click chooses the entry in the tree.
 */
function PinnedGroup({ tree, load, loaded }: { tree: TreeState; load: (dir: string) => Promise<void>; loaded: Set<string> }) {
  const [all, setAll] = useState(false);
  const pinned = tree.marks.pinned;
  // Whether an entry is a folder, and whether it is still there, its folder's listing says
  useEffect(() => {
    for (const dir of new Set(pinned.map(parentOf))) if (!loaded.has(dir)) void load(dir);
  }, [pinned, load, loaded]);
  const entries = pinned
    .map((path) => tree.listings[parentOf(path)]?.find((e) => e.path === path))
    .filter((e): e is Entry => !!e);
  if (entries.length === 0) return null;
  const shown = all ? entries : entries.slice(0, PINNED_SHOWN);
  return (
    <AlignedSigns className="mt-1.5 max-h-[35%] shrink-0 overflow-y-auto border-b border-line pr-3 pb-1.5 pl-1">
      <div className="flex h-6 items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
        <Pin className="size-3" />
        {t("Pinned")}
      </div>
      {shown.map((entry) => (
        <Row key={entry.path} entry={entry} depth={0} tree={tree} pin />
      ))}
      {entries.length > PINNED_SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="action-text ml-7 text-[11px] text-slate-500">
          {all ? t("fewer") : t("+ {n} more", { n: entries.length - PINNED_SHOWN })}
        </button>
      )}
    </AlignedSigns>
  );
}

/** What each filter is called, in the popup and as a chip under the search. */
function useFilterLabels(): (chip: Chip) => ReactNode {
  const marks = useSessionMarks();
  const words: Partial<Record<Chip, string>> = {
    changed: t("changed"),
    new: t("new"),
    deleted: t("deleted"),
    unviewed: t("not viewed yet"),
    nosession: t("without a session"),
    hints: t("@ai open"),
    flags: t("⚑ look at this"),
    pinned: t("pinned"),
    guides: t("guide files"),
    ignored: t("ignored by git"),
    hidden: t("hidden"),
  };
  return (chip) => {
    if (chip.startsWith("session:")) {
      const m = marks.of(chip.slice(8));
      return (
        <span className="flex min-w-0 items-center gap-1">
          {m && <SessionBadge mark={m} titled={false} />}
          <span className="truncate">{m?.title ?? m?.short ?? t("a session")}</span>
        </span>
      );
    }
    return words[chip] ?? chip;
  };
}

const GROUP_NAME: Record<ChipGroup, string> = { what: "What", by: "By", marked: "Marked", also: "Also" };

/**
 * The funnel in the search field: the filters in groups, the group's name on the left so each line
 * reads as a sentence (user, 2026-12-03). Or within a line, and between lines; "Also" lets hidden
 * things in. Closes with Esc and a click beside it.
 */
function FilterButton({ chips, onChange }: { chips: Chip[]; onChange: (chips: Chip[]) => void }) {
  const box = usePopover<HTMLSpanElement>();
  const label = useFilterLabels();
  const { sessions } = useUncommitted();
  const groups: [ChipGroup, Chip[]][] = [
    ["what", ["changed", "new", "deleted", "unviewed"]],
    ["by", [...sessions.map((id): Chip => `session:${id}`), "nosession"]],
    ["marked", ["hints", "flags", "pinned", "guides"]],
    ["also", ["ignored", "hidden"]],
  ];
  const flip = (chip: Chip) => onChange(chips.includes(chip) ? chips.filter((c) => c !== chip) : [...chips, chip]);
  return (
    <span ref={box.ref} className="relative flex">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={box.open}
        aria-label={t("Filter")}
        title={t("Filter")}
        onClick={(e) => {
          e.preventDefault();
          box.setOpen(!box.open);
        }}
        className={`flex items-center gap-0.5 rounded px-0.5 hover:text-slate-100 ${box.open || chips.length ? "text-brand-soft" : "text-slate-500"}`}
      >
        <Filter className="size-3.5" />
        {chips.length > 0 && <span className="text-[11px] tabular-nums">{chips.length}</span>}
      </button>
      {box.open && (
        <div role="dialog" className="surface-overlay absolute right-0 bottom-full z-30 mb-2 w-[300px] rounded-lg p-2.5 text-[12px]">
          <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2">
            {groups.map(([group, list]) => (
              <Fragment key={group}>
                <span className="pt-0.5 text-slate-500">{t(GROUP_NAME[group])}</span>
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  {list.map((chip) => (
                    <label key={chip} className="flex min-w-0 cursor-pointer items-center gap-1.5 text-slate-200">
                      <input type="checkbox" checked={chips.includes(chip)} onChange={() => flip(chip)} />
                      {label(chip)}
                    </label>
                  ))}
                </span>
              </Fragment>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500">{t("Or within a line, and between the lines.")}</p>
        </div>
      )}
    </span>
  );
}

/** Only the filters chosen, as chips above the search; nothing when there are none. */
function ActiveFilters({ chips, onChange }: { chips: Chip[]; onChange: (chips: Chip[]) => void }) {
  const label = useFilterLabels();
  if (chips.length === 0) return null;
  const chip = "flex max-w-full items-center gap-1 rounded-full border px-2 py-px text-[11px]";
  return (
    <div className="flex flex-wrap items-center gap-1 pt-1.5">
      {chips.map((c) => (
        <span key={c} className={`${chip} border-ai/60 bg-ai/15 text-slate-100`}>
          {label(c)}
          <button type="button" aria-label={t("Remove the filter")} onClick={() => onChange(chips.filter((x) => x !== c))} className="text-slate-400 hover:text-slate-100">
            ×
          </button>
        </span>
      ))}
      {chips.length > 1 && (
        <button type="button" onClick={() => onChange([])} className={`${chip} border-line text-slate-400 hover:text-slate-100`}>
          {t("all off")} ×
        </button>
      )}
    </div>
  );
}

/** A name typed in place: Enter takes it, Escape or a click elsewhere leaves it. */
function NameInput({ initial, onDone, onCancel }: { initial: string; onDone: (name: string) => void; onCancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    // The name without its extension is what one usually changes
    const dot = initial.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  return (
    <input
      ref={input}
      defaultValue={initial}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          const name = e.currentTarget.value.trim();
          if (name) onDone(name);
          else onCancel();
        } else if (e.key === "Escape") onCancel();
      }}
      onBlur={onCancel}
      className="min-w-0 flex-1 rounded border border-ai bg-base px-1 text-slate-100 outline-none"
    />
  );
}

/** The line where the name of a new file or folder is typed, first in its folder. */
function NewRow({ dir, folder, depth, tree }: { dir: string; folder: boolean; depth: number; tree: TreeState }) {
  const Icon = folder ? Folder : File;
  return (
    <div style={{ paddingLeft: 6 + depth * 14 }} className="flex h-[26px] items-center gap-1.5 pr-1.5">
      <span className="w-3.5 shrink-0" />
      <Icon className="size-4 shrink-0 text-slate-400" />
      <NameInput
        initial=""
        onCancel={() => tree.setEditing(null)}
        onDone={(name) => {
          tree.setEditing(null);
          pathCreate(dir, name, folder)
            .then((made) => {
              tree.reload(dir);
              // A new file is made to be written: it opens in the editor
              if (!folder) openAs(made, "edit");
            })
            .catch((e) => tree.fail(String(e)));
        }}
      />
    </div>
  );
}

/** A file deleted and not committed: grey where it was, so the tree shows what went. */
function GhostRow({ path, depth, tree }: { path: string; depth: number; tree: TreeState }) {
  const name = baseName(path);
  return (
    <div
      data-tree-path={path}
      onContextMenu={(e) => tree.menu(e, "", pathItems(path, false, true).slice(2))}
      style={{ paddingLeft: 6 + depth * 14 }}
      className="flex h-[26px] cursor-default items-center gap-1.5 rounded-md pr-1.5 text-slate-500"
      title={t("Deleted, not committed yet")}
    >
      <span className="w-3.5 shrink-0" />
      <File className="size-4 shrink-0" />
      <span className="truncate line-through">{name}</span>
      <span className={`ml-auto w-3 text-center font-mono text-[11px] ${stateColor.D}`}>{stateSymbol("D")}</span>
    </div>
  );
}

/** What a folder holds, when the mouse rests on its name (docs/DATEISPALTE.md, C3). */
function FolderCard({ entry, tree, inside, hidden, pinned }: { entry: Entry; tree: TreeState; inside: number; hidden: ReturnType<typeof hiddenBy>; pinned: boolean }) {
  const [stats, setStats] = useState<{ files: number; bytes: number; truncated: boolean } | null>(null);
  const marks = useSessionMarks();
  useEffect(() => {
    let alive = true;
    pathStats(entry.path)
      .then((s) => alive && setStats(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [entry.path]);
  const writers = [...new Set([...tree.touched.keys()].filter((p) => p.startsWith(`${entry.path}/`)).map((p) => marks.writer(p)).filter(Boolean))];
  return (
    <span className="flex flex-col gap-0.5 text-[12px]">
      <span className="font-mono text-slate-100">{entry.path}/</span>
      {stats ? (
        <span>
          {stats.truncated ? t("more than {files}", { files: plural(stats.files, "file") }) : plural(stats.files, "file")} · {size(stats.bytes)} · ≈ {tokensFor(stats.bytes).toLocaleString()} {t("tokens")}
        </span>
      ) : (
        <span className="text-slate-500">{t("Looking…")}</span>
      )}
      {inside > 0 && <span className="text-changed">{t("{changes} inside", { changes: plural(inside, "uncommitted change") })}</span>}
      {writers.length > 0 && (
        <span>
          {t("Written by")} {writers.map((w) => marks.of(w)?.short ?? "?").join(", ")}
        </span>
      )}
      {pinned && <span>{t("Pinned")}</span>}
      {hidden && <span className="text-slate-500">{hiddenWhy(hidden)}</span>}
    </span>
  );
}

/** One button of the toolbar under the header: the icon, its name in the tooltip. */
function BarTool({ icon: Icon, label, onClick }: { icon: typeof Search; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded-md p-1.5 text-slate-400 hover:bg-raised hover:text-slate-100">
      <Icon className="size-4" />
    </button>
  );
}

/**
 * The file list's own quick settings: how hidden things show, whether git's ignored counts as
 * hidden, whether the sessions' dots stay, whether @ai hints are marked; the rest in the settings.
 */
function FileQuickSettings({ settings, onChange }: { settings: FileSettings; onChange: (change: Partial<FileSettings>) => void }) {
  const menu = usePopover<HTMLDivElement>();
  const files = useContext(FilesWidthContext);
  const check = (label: string, on: boolean, flip: () => void) => (
    <label className="flex cursor-pointer items-start gap-2 px-3 py-1 leading-snug whitespace-normal text-slate-200 hover:bg-overlay-hover">
      <input type="checkbox" checked={on} onChange={flip} className="mt-0.5 shrink-0" />
      <span className="min-w-0">{label}</span>
    </label>
  );
  return (
    <div ref={menu.ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        title={t("Show in the file list")}
        onClick={() => menu.setOpen(!menu.open)}
        className={`rounded-md p-1.5 hover:bg-raised hover:text-slate-100 ${menu.open ? "bg-raised text-slate-100" : "text-slate-400"}`}
      >
        <SlidersHorizontal className="size-4" />
      </button>
      {menu.open && (
        <Panel width="w-[360px]" up>
          <Heading>{t("Show in the file list")}</Heading>
          <div className="flex items-center gap-2 px-3 py-1 text-slate-200">
            <span className="flex-1">{t("Hidden things")}</span>
            <select value={settings.look} onChange={(e) => onChange({ look: e.target.value as FileSettings["look"] })} className="rounded border border-line bg-base px-1 py-0.5 text-[12px]">
              <option value="dim">{t("faded")}</option>
              <option value="hide">{t("not shown")}</option>
            </select>
          </div>
          {check(t("Hide what git ignores"), settings.gitIgnored, () => onChange({ gitIgnored: !settings.gitIgnored }))}
          {check(t("Compact folders with a single subfolder"), settings.compact, () => onChange({ compact: !settings.compact }))}
          {check(t("Keep change marks until the commit"), settings.keepDots, () => onChange({ keepDots: !settings.keepDots }))}
          {check(t("Mark files with @ai hints"), settings.hints, () => onChange({ hints: !settings.hints }))}
          {check(t("Mark files with the sessions that changed them"), settings.sessionMarks, () => onChange({ sessionMarks: !settings.sessionMarks }))}
          {files && (
            <>
              <div className="mt-1 border-t border-overlay-line" />
              <Heading>{t("File list width")}</Heading>
              <div className="flex gap-1 px-3 pb-1.5">
                {FILE_WIDTHS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    title={`${w.width} px`}
                    aria-pressed={files.width === w.width}
                    onClick={() => files.set(w.width)}
                    className={`flex-1 rounded-md border px-2 py-1 text-[12px] ${files.width === w.width ? "border-ai/60 bg-overlay-hover text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`}
                  >
                    {t(w.label)}
                  </button>
                ))}
              </div>
            </>
          )}
          {/* No way to the settings here: the project bar has it (user, 2026-12-03) */}
          <div className="h-1.5" />
        </Panel>
      )}
    </div>
  );
}

/**
 * On the row of a repository's folder: its branch, tinted when there are uncommitted changes.
 * A click opens the Git actions right here.
 */
function RepoBadge({ repo, tree }: { repo: RepoStatus; tree: TreeState }) {
  const sync = aheadBehind(repo);
  const dirty = repo.files.length > 0;
  return (
    <Tooltip content={<RepoTooltip repo={repo} />}>
      <button
        type="button"
        aria-label={t("Git actions for {repo}, branch {branch}", { repo: repo.name, branch: repo.branch ?? t("detached") })}
        onClick={(e) => {
          e.stopPropagation();
          tree.onRepoActions(repo.path, e.currentTarget, false);
        }}
        className={`flex max-w-32 items-center gap-1 rounded px-1 font-mono text-[11px] hover:bg-slate-700 ${
          repo.error ? "text-problem" : dirty ? "text-changed" : "text-slate-500"
        }`}
      >
        <GitBranch className="size-3 shrink-0" />
        <span className="truncate">{repo.error ? t("error") : (repo.branch ?? t("detached"))}</span>
        {sync && <span className="shrink-0 text-slate-500">{sync}</span>}
      </button>
    </Tooltip>
  );
}

/**
 * The hover tools of a tree row. Every file and folder can be pinned and handed to the AI from here ("Copy
 * reference", as easy to find as in the other lists) (user, 2026-12-09). The rest stays in the context menu.
 */
function TreeTools({ path, isDir, pinned, onPin }: { path: string; isDir: boolean; pinned: boolean; onPin: () => void }) {
  const mine = (
    <>
      <PinTool pinned={pinned} says={pinned ? undefined : t("Shown in the group “Pinned” above the tree")} onClick={onPin} />
      <ToolGap />
      <ReferenceTool text={() => fileReference(path, isDir)} says={isDir ? t("Names the folder, to paste into a chat") : t("Names the file, to paste into a chat")} />
    </>
  );
  if (!isDir) return <FileTools lean path={path} isDir={false} last={mine} />;
  return <HoverTools>{mine}</HoverTools>;
}
