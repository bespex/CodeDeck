// The one place that talks to the Rust backend. Outside the Tauri window (plain `npm run dev`
// in a browser) it answers from the sample data instead, so the UI can be worked on alone.

import { parsePatch } from "./diff";
import { invoke as tauriInvoke, isTauri, type InvokeArgs } from "@tauri-apps/api/core";
import type { EventCallback, EventName, UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { counted, timed, watchStalls } from "./perf";

/** Every backend call, timed (`perf.ts`). */
function invoke<T>(command: string, args?: InvokeArgs): Promise<T> {
  return timed(command, tauriInvoke<T>(command, args));
}

/**
 * Events for this window. One process serves every window (D25): what concerns a project goes to
 * its window only, what concerns all (settings, shortcuts) reaches every window. Counted (`perf.ts`).
 */
function listen<T>(event: EventName, handler: EventCallback<T>): Promise<UnlistenFn> {
  return getCurrentWebviewWindow().listen<T>(event, (e) => (counted(String(event)), handler(e)));
}
import { project as mockProject, tree as mockTree, plan as mockPlan, type FileNode, type GitState } from "./mock";
import { baseName } from "./paths";
import type { Said, Told } from "./talkModel";

/** The commit the mock's root repository is on. */
const MOCK_ROOT_HEAD = "root0".padEnd(40, "0");

export interface ProjectInfo {
  name: string;
  /** Absolute path of the root */
  path: string;
  /** For display, home shortened to `~` */
  root: string;
  /** The display path cut into its folders, each with the absolute path it stands for */
  crumbs: Crumb[];
}

interface Crumb {
  label: string;
  path: string;
}

/** One row of the file list. Paths are project-relative with `/`; the root is `""`. */
export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  /** Bytes; 0 for folders */
  size: number;
}

export type { GitState };

export interface FileStatus {
  /** Project-relative */
  path: string;
  state: GitState;
  /** Part of the change is in the index */
  staged: boolean;
  /** An untracked folder: everything below it is untracked too */
  dir: boolean;
}

export interface RepoStatus {
  /** Project-relative; `""` for the repo the whole project belongs to */
  path: string;
  name: string;
  /** The project root lies inside this repo, below its top level */
  outer: boolean;
  /** Then: the root's path within the repo, else `""` */
  prefix: string;
  /** A linked worktree: the folder name of the repository it belongs to */
  worktreeOf: string | null;
  branch: string | null;
  /** The commit checked out; null before the first commit */
  head: string | null;
  upstream: string | null;
  /** Names of the remotes; empty when there is nowhere to push or fetch from */
  remotes: string[];
  ahead: number;
  behind: number;
  files: FileStatus[];
  /** What git ignores, project-relative; a folder stands for all in it */
  ignored: string[];
  error: string | null;
}

/** One git command that ran, as one would type it in the repo's directory. */
export interface GitRun {
  /** Counts up from 1 in this window's process */
  id: number;
  repo: string;
  command: string;
  ok: boolean;
  /** Exit code; null when git could not start */
  code: number | null;
  ms: number;
  /** Unix milliseconds */
  at: number;
  /** It changed something (add, commit, push…), not only read */
  changes: boolean;
  /** What it printed, stdout then stderr; very long output is cut */
  output: string;
}

export interface PathStats {
  files: number;
  bytes: number;
  truncated: boolean;
}

export interface FsChange {
  /** Directories whose listing may have changed */
  dirs: string[];
  /** What was created, changed or removed */
  paths: string[];
}

/** Running inside the Tauri window, with the real backend. */
export const live = isTauri();
// The page's own stalls are measured in the app only; the preview has nothing to compare with
if (live) watchStalls();

/** Rough token estimate for text of a given size. */
export const tokensFor = (bytes: number) => Math.ceil(bytes / 4);

export function projectInfo(): Promise<ProjectInfo> {
  if (live) return invoke("project_info");
  return Promise.resolve(mockInfo(MOCK_PATH));
}

/** Closes this project window ("Close project"); the last one leaves the start page. */
export function closeWindow(): Promise<void> {
  if (live) return invoke("close_window");
  console.info("would close this window");
  return Promise.resolve();
}

/** Switches this window to another directory (absolute path). */
export function openProject(path: string): Promise<ProjectInfo> {
  if (live) return invoke("open_project", { path });
  mockRecent.splice(0, mockRecent.length, path, ...mockRecent.filter((p) => p !== path));
  mockOverviewListeners.forEach((l) => l());
  return Promise.resolve(mockInfo(path));
}

/** Opens a file (project-relative) in the system's default program, a folder in the file manager. */
export function openPath(path: string): Promise<void> {
  if (live) return invoke("open_path", { path });
  console.info("would open", path);
  return Promise.resolve();
}

/** Viewing or editing: CodeDeck keeps a program for each, per kind of file. */
export type Role = "view" | "edit";

export interface App {
  /** Desktop file id, e.g. `org.gnome.TextEditor.desktop` */
  id: string;
  name: string;
  /** Registered for exactly this type, not just a broader one such as `text/plain` */
  recommended: boolean;
  /** Chosen in CodeDeck before, for any kind of file */
  used: boolean;
}

export interface FileApps {
  /** The kind of file a choice is remembered for, e.g. `*.md` */
  kind: string;
  mime: string;
  /** The system's default program for the type */
  system: App | null;
  /** `chosen`: picked in CodeDeck, else it is the system's default */
  view: { app: App | null; chosen: boolean };
  edit: { app: App | null; chosen: boolean };
  /** Every program installed for the type, the system's default first */
  candidates: App[];
}

/** Opens a file (project-relative) in its program for viewing or editing. */
/** Where a viewer opens over the deck: its content less a margin, at least the smallest size. */
function viewerPlace(deck: { x: number; y: number; width: number; height: number }, margin = 20, least = 800) {
  const width = Math.max(least, deck.width - 2 * margin);
  const height = Math.max(least, deck.height - 2 * margin);
  return { x: deck.x + (deck.width - width) / 2, y: deck.y + (deck.height - height) / 2, width, height };
}

export function openFile(path: string, role: Role, line?: number): Promise<void> {
  // A be spex viewer opens over the deck's content, 20 px inside it all round, where one was just
  // looking; never smaller than 800 × 800, then centred over the deck (user, 2026-11-21). Other
  // programs place themselves
  const deck = role === "view" ? document.querySelector('[data-tour="deck-view"]')?.getBoundingClientRect() : undefined;
  const place = deck ? viewerPlace(deck) : null;
  if (live) return invoke("open_file", { path, role, line: line ?? null, place });
  console.info(`would ${role}`, path);
  return Promise.resolve();
}

const mockApps: App[] = [
  { id: "org.gnome.TextEditor.desktop", name: "Text Editor", recommended: true, used: false },
  { id: "code.desktop", name: "Visual Studio Code", recommended: false, used: false },
];
const mockChoices: Record<Role, Record<string, string>> = { view: {}, edit: {} };

export function fileApps(path: string): Promise<FileApps> {
  if (live) return invoke("file_apps", { path });
  const name = baseName(path);
  const kind = name.lastIndexOf(".") > 0 ? `*${name.slice(name.lastIndexOf(".")).toLowerCase()}` : name;
  const pick = (role: Role) => {
    const app = mockApps.find((a) => a.id === mockChoices[role][kind]);
    return { app: app ?? mockApps[0], chosen: !!app };
  };
  return Promise.resolve({ kind, mime: "text/plain", system: mockApps[0], view: pick("view"), edit: pick("edit"), candidates: mockApps });
}

/** Remembers a program for viewing or editing this kind of file; `null`: the system's default. */
export function chooseFileApp(path: string, role: Role, app: string | null): Promise<void> {
  if (live) return invoke("choose_file_app", { path, role, app });
  const name = baseName(path);
  const kind = name.lastIndexOf(".") > 0 ? `*${name.slice(name.lastIndexOf(".")).toLowerCase()}` : name;
  if (app) mockChoices[role][kind] = app;
  else delete mockChoices[role][kind];
  return Promise.resolve();
}

/** Shows a file selected in its folder in the default file manager; a folder is opened itself. */
export function showInFileManager(path: string): Promise<void> {
  if (live) return invoke("show_in_file_manager", { path });
  console.info("would show in the file manager", path);
  return Promise.resolve();
}

/** Opens a directory in a new, independent CodeDeck window; `view`: what it shows then (`src/arrival.ts`). */
export function openWindow(path: string, view?: string): Promise<void> {
  if (live) return invoke("open_window", { path, view: view ?? null });
  window.open(`?project=${encodeURIComponent(path)}`, "_blank");
  return Promise.resolve();
}

/** The system's folder dialog; `null` when cancelled. */
export function pickFolder(): Promise<string | null> {
  if (live) return invoke("pick_folder");
  return Promise.resolve(window.prompt("Open project", "/home/you/projects/"));
}

/** Lists one directory. The backend watches every directory listed this way. */
export function readDir(path: string): Promise<Entry[]> {
  if (live) return invoke("read_dir", { path });
  const nodes = path ? find(mockTree, path)?.children : mockTree;
  return nodes ? Promise.resolve(nodes.map(toEntry)) : Promise.reject(`${path}: not found`);
}

export function pathStats(path: string): Promise<PathStats> {
  if (live) return invoke("path_stats", { path });
  const files = leaves(find(mockTree, path));
  const bytes = files.reduce((sum, f) => sum + (f.tokens ?? 0) * 4, 0);
  return Promise.resolve({ files: files.length, bytes, truncated: false });
}

/** A file in the scratch folder (`.scratch/` in the project). */
export interface WorkFile {
  /** Project-relative, beginning with `.scratch/` */
  path: string;
  size: number;
  /** Unix milliseconds of the last change */
  modified: number;
  /** A backup folder or a checkout listed as one entry: how many files it holds (size and time are its total and newest) */
  files?: number;
}

const DAY = 24 * 3600_000;
let mockScratch: WorkFile[] = [
  // Icon variants a session just drew: the Workbench shows them as thumbnails
  ...["a", "b", "c", "d"].map((v, i) => ({ path: `.scratch/icons/icon-${v}.svg`, size: 900 + i * 40, modified: Date.now() - (6 + i) * 60_000 })),
  { path: ".scratch/werkbank-zonen.md", size: 3100, modified: Date.now() - 5 * 60_000 },
  // A copy of a repository: the backend lists it as one entry
  { path: ".scratch/backup-before-rewrite.git", size: 2_100_000, modified: Date.now() - 20 * 60_000, files: 4059 },
  { path: ".scratch/bench_limiter.py", size: 2100, modified: Date.now() - 25 * 60_000 },
  { path: ".scratch/bench-results.csv", size: 14_300, modified: Date.now() - 24 * 60_000 },
  { path: ".scratch/load-test.log", size: 1_400_000, modified: Date.now() - 9 * DAY },
  { path: ".scratch/sketches/limiter-sketch.html", size: 210_000, modified: Date.now() - 12 * DAY },
  // A folder of a longer piece of work, so the preview shows the tree
  ...Array.from({ length: 14 }, (_, i) => ({
    path: `.scratch/shots/hb-${["bar", "menu", "about", "settings", "keys", "quick", "notif"][i % 7]}-${Math.floor(i / 7) + 1}.png`,
    size: 80_000 + i * 3000,
    modified: Date.now() - (90 + i) * 60_000,
  })),
  { path: ".scratch/shots/old/first.png", size: 51_000, modified: Date.now() - 2 * DAY },
  // Copied into the project as docs/limits.md, left behind here
  { path: ".scratch/limits.md", size: 1_800, modified: Date.now() - 3 * DAY },
  // A draft with two variants, a component and its assets (E5: one entry, three entry points)
  { path: ".scratch/werkbank/index.html", size: 18_000, modified: Date.now() - 3 * 60_000 },
  { path: ".scratch/werkbank/variante-b.html", size: 16_500, modified: Date.now() - 4 * 60_000 },
  { path: ".scratch/werkbank/Zonen.tsx", size: 4_200, modified: Date.now() - 8 * 60_000 },
  ...["preview.png", "style.css", "data.json", "logo.svg"].map((n, i) => ({ path: `.scratch/werkbank/assets/${n}`, size: 2000 + i * 500, modified: Date.now() - (10 + i) * 60_000 })),
  // CodeDeck's own: a review it wrote, shown in the footer, never as a draft
  { path: ".scratch/reviews/limiter-review.md", size: 2_400, modified: Date.now() - 50 * 60_000 },
];

/** The files in the scratch folder, newest first; from now on a new one there is reported at once. */
export function scratchList(): Promise<WorkFile[]> {
  if (live) return invoke("scratch_list");
  return Promise.resolve([...mockScratch]);
}

/** Old scratch files to the trash by the expiry rules, sparing `protected`; what went (U8.5). */
export function scratchExpire(protectedPaths: string[]): Promise<string[]> {
  if (live) return invoke("scratch_expire", { protected: protectedPaths });
  console.info("scratch expiry, protected:", protectedPaths.length);
  return Promise.resolve([]);
}

/** The titles drafts give themselves (`<title>`, first heading), in the order asked; null where there is none. */
export function scratchTitles(paths: string[]): Promise<(string | null)[]> {
  if (live) return invoke("scratch_titles", { paths });
  const known: Record<string, string> = { ".scratch/werkbank/index.html": "Werkbank neu: drei Zonen", ".scratch/sketches/limiter-sketch.html": "Limiter: Grenzen je Client" };
  return Promise.resolve(paths.map((p) => known[p] ?? null));
}

/** A picture of the scratch folder as a `data:` address for a thumbnail; null for other files or big ones. */
export function scratchThumbnail(path: string): Promise<string | null> {
  if (live) return invoke("scratch_thumbnail", { path });
  // The picture of the draft in .scratch/werkbank/: a page with three zones
  if (path.endsWith("werkbank/assets/preview.png")) {
    const page = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 90"><rect width="140" height="90" fill="#f4f1ea"/><rect width="140" height="12" fill="#d9d2c3"/><rect x="8" y="20" width="60" height="62" rx="3" fill="#e8b88f"/><rect x="74" y="20" width="58" height="28" rx="3" fill="#b9c7d8"/><rect x="74" y="54" width="58" height="28" rx="3" fill="#c5d6b4"/></svg>';
    return Promise.resolve(`data:image/svg+xml;base64,${btoa(page)}`);
  }
  const m = path.match(/icon-([a-d])\.svg$/);
  if (!m) return Promise.resolve(null);
  const shapes: Record<string, string> = {
    a: '<polygon points="32,8 54,20 54,44 32,56 10,44 10,20" fill="none" stroke="#f26500" stroke-width="6"/>',
    b: '<circle cx="32" cy="32" r="22" fill="none" stroke="#7aa2f7" stroke-width="6"/>',
    c: '<rect x="12" y="12" width="40" height="40" rx="6" fill="none" stroke="#9ece6a" stroke-width="6"/>',
    d: '<polygon points="32,10 56,52 8,52" fill="none" stroke="#e0a868" stroke-width="6" stroke-linejoin="round"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${shapes[m[1]]}</svg>`;
  return Promise.resolve(`data:image/svg+xml;base64,${btoa(svg)}`);
}

/** A picture of the project as a `data:` address for the preview of the file card; null for other files or big ones. */
export function fileImage(path: string): Promise<string | null> {
  if (live) return invoke("file_image", { path });
  if (!/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) return Promise.resolve(null);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" fill="#24283b"/><circle cx="40" cy="40" r="22" fill="none" stroke="#f26500" stroke-width="6"/><rect x="70" y="20" width="34" height="40" rx="4" fill="#7aa2f7"/></svg>';
  return Promise.resolve(`data:image/svg+xml;base64,${btoa(svg)}`);
}

/** Opens an HTML file of the project in the default browser. */
export function openInBrowser(path: string): Promise<void> {
  if (live) return invoke("open_in_browser", { path });
  console.info("would open in the browser", path);
  return Promise.resolve();
}

/** What the user marked in the project's file list (`filemarks.rs`). */
export interface FileMarks {
  hidden: string[];
  /** Hidden by default (the scratch folder, the list in the settings) and shown again */
  shown: string[];
  /** Pinned files and folders: a group on top of the tree (docs/ENTSCHLACKEN.md 3) */
  pinned: string[];
  /** Scratch files and folders kept from expiry (U8.5) */
  kept?: string[];
}

let mockMarks: FileMarks = { hidden: [], shown: [], pinned: ["docs", "src/middleware/rate_limit.rs"], kept: [".scratch/sketches"] };

export function fileMarks(): Promise<FileMarks> {
  if (live) return invoke("file_marks");
  return Promise.resolve(mockMarks);
}

export type FileMarkKind = "hidden" | "shown" | "pinned" | "kept";

/** Marks a path (`hidden`, `shown`, `pinned`, `kept`) or takes the mark off; the marks afterwards. */
export function setFileMark(kind: FileMarkKind, path: string, on: boolean): Promise<FileMarks> {
  if (live) return invoke("set_file_mark", { kind, path, on });
  const without = (list: string[]) => list.filter((p) => p !== path);
  const add = (list: string[]) => (on ? [...list, path].sort() : list);
  let { hidden, shown, pinned } = mockMarks;
  if (kind === "kept") {
    mockMarks = { ...mockMarks, kept: add(without(mockMarks.kept ?? [])) };
    return Promise.resolve(mockMarks);
  }
  if (kind === "pinned") pinned = add(without(pinned));
  else {
    // Hiding takes it off the shown again, and the other way round
    hidden = without(hidden);
    shown = without(shown);
    if (kind === "hidden") hidden = add(hidden);
    else shown = add(shown);
  }
  mockMarks = { ...mockMarks, hidden, shown, pinned };
  return Promise.resolve(mockMarks);
}

/** Renames a file or folder in place; its new project-relative path. */
export function pathRename(path: string, name: string): Promise<string> {
  if (live) return invoke("path_rename", { path, name });
  return Promise.resolve(path.includes("/") ? `${path.slice(0, path.lastIndexOf("/"))}/${name}` : name);
}

/** What a drop of files from a file manager did: entries of the project moved, others copied in. */
export interface Dropped {
  /** Entries of the project moved within it: old and new path */
  moved: [from: string, to: string][];
  /** New in the project: copied, or moved in from elsewhere */
  added: string[];
}

/** Files and folders by absolute path dropped on the folder `dir` (`""`: the top), copied or moved
 *  as the drag says; nothing is overwritten. */
export function pathDrop(paths: string[], dir: string, mode: "copy" | "move"): Promise<Dropped> {
  if (live) return invoke("path_drop", { paths, dir, mode });
  console.info(mode, paths, "into", dir || "(top)");
  const name = (p: string) => baseName(p);
  return Promise.resolve({ moved: [], added: paths.map((p) => (dir ? `${dir}/${name(p)}` : name(p))) });
}

/**
 * Drags files and folders of the project (relative paths) out as the files themselves, while the
 * mouse button is down (`dragout.rs`): file managers, mail and chat programs take them as from a
 * file manager. Not in the preview, which keeps the drag of the page.
 */
export function dragOut(paths: string[]): Promise<void> {
  if (live) return invoke("drag_out", { paths });
  return Promise.reject("no drags out of the preview");
}

/** When a drag of `dragOut` is over (dropped somewhere or not). */
export function onDragOutEnded(handler: () => void): () => void {
  if (!live) return () => {};
  const off = getCurrentWebviewWindow().listen("drag_out_ended", () => handler());
  return () => void off.then((f) => f());
}

/**
 * Files dropped on the window, by their absolute paths (the page itself only learns names). The
 * preview has no drops from outside: `window.mockDrop(paths)` stands in for one.
 */
export function onFilesDropped(handler: (paths: string[]) => void): () => void {
  if (!live) {
    (window as unknown as { mockDrop?: (paths: string[]) => void }).mockDrop = handler;
    return () => {};
  }
  const off = getCurrentWebviewWindow().onDragDropEvent((e) => {
    if (e.payload.type === "drop") handler(e.payload.paths);
  });
  return () => void off.then((f) => f());
}

/** Makes an empty file or folder in `dir` (`""`: the top); its path. */
export function pathCreate(dir: string, name: string, folder: boolean): Promise<string> {
  if (live) return invoke("path_create", { dir, name, folder });
  return Promise.resolve(dir ? `${dir}/${name}` : name);
}

/** Moves files or folders into the folder `dir` (`""`: the top), keeping their names; what moved, old and new path. */
export function pathMove(paths: string[], dir: string): Promise<[from: string, to: string][]> {
  if (live) return invoke("path_move", { paths, dir });
  console.info("move", paths, "into", dir || "(top)");
  return Promise.resolve(paths.map((p) => [p, dir ? `${dir}/${p.split("/").pop()}` : (baseName(p))]));
}

/** Moves files or folders of the project to the trash. */
export function pathTrash(paths: string[]): Promise<void> {
  if (live) return invoke("path_trash", { paths });
  console.info("trash", paths);
  return Promise.resolve();
}

/** Every file of the project, project-relative: the search over the whole project. */
export function projectFiles(): Promise<string[]> {
  if (live) return invoke("project_files");
  return Promise.resolve([...mockTree.flatMap((n) => leaves(n)).map((f) => f.path), ...mockScratch.map((f) => f.path)].sort());
}

/** What a name in a session's text means (`fileops::named`): files of the project, or one outside it. */
export interface Named {
  inside: string[];
  outside: string | null;
}

export async function pathNamed(name: string): Promise<Named> {
  if (live) return invoke("path_named", { name });
  if (/^[/~]/.test(name)) return { inside: [], outside: name };
  const end = name.replace(/^\.\//, "").replace(/\/$/, "");
  const files = await projectFiles();
  return { inside: files.includes(end) ? [end] : files.filter((f) => f.endsWith(`/${end}`)), outside: null };
}

/** Shows a file outside the project in the file manager. */
export function showNamedOutside(path: string): Promise<void> {
  if (live) return invoke("show_named_outside", { path });
  console.info("would show in the file manager", path);
  return Promise.resolve();
}

/** The role of a guide file (`guides.rs`). */
export type GuideRole = "instructions" | "readme" | "tasks" | "roadmap";

/** A file that steers the work with the AI: instructions, README, TODO, ROADMAP (U8.2). */
export interface Guide {
  path: string;
  role: GuideRole;
}

/** The project's guide files, top folder first in the order of the roles, then deeper instructions. */
export function guideFiles(): Promise<Guide[]> {
  if (live) return invoke("guide_files");
  const roles: [GuideRole, string[]][] = [
    ["instructions", ["CLAUDE.md", "AGENTS.md"]],
    ["readme", ["README.md"]],
    ["tasks", ["TODO.md"]],
    ["roadmap", ["ROADMAP.md"]],
  ];
  const files = mockTree.flatMap((n) => leaves(n)).map((f) => f.path);
  const found = roles.flatMap(([role, names]) => files.filter((f) => names.includes(f)).map((path) => ({ path, role })));
  return Promise.resolve(found.filter((g, i) => found.findIndex((o) => o.path === g.path) === i));
}

/** Where an entry of a planning file stands. */
export type PlanState = "open" | "active" | "done";

/** One line of a planning file: its text as a title and where it is (line from 1). */
export interface PlanEntry {
  text: string;
  line: number;
  state: PlanState;
  /** `T13`, ideas `I4` */
  id?: string | null;
  /** The indented lines below the entry */
  detail?: string | null;
  /** The file the line counts in, when it is not the one the entry is listed with */
  path?: string | null;
}

export interface PlanStage {
  /** Before the colon of the heading: `M3`, `MVP 3`, `U8` */
  id: string;
  title: string;
  state: PlanState;
  goal: string | null;
  line: number;
  steps: PlanEntry[];
  /** The steps name tasks by id: their order is the order of work, the next one the first not done */
  ordered?: boolean;
}

/** What the project's planning files say (`guides.rs`, U8.3); a part is null without its file. */
export interface Plan {
  roadmap: { path: string; title: string | null; goal: string | null; asOf: string | null; stages: PlanStage[]; later: number } | null;
  tasks: { path: string; questions: PlanEntry[]; tasks: PlanEntry[]; ideas: PlanEntry[] } | null;
}

/**
 * Puts the tasks of a roadmap stage in a new order (T24): `order` names them by their place now, `ids`
 * says what the window saw, so a file changed meanwhile is not overwritten.
 */
export function roadmapReorder(path: string, stageLine: number, ids: (string | null)[], order: number[]): Promise<void> {
  if (live) return invoke("roadmap_reorder", { path, stageLine, ids, order });
  console.info("roadmap reorder", path, stageLine, order);
  return Promise.resolve();
}

export function guidePlan(): Promise<Plan> {
  if (live) return invoke("guide_plan");
  // `?plan=todo`: no roadmap; `?plan=ideas`: only ideas; `?plan=none`: no planning file
  const which = new URLSearchParams(window.location.search).get("plan");
  if (which === "todo") return Promise.resolve({ ...mockPlan, roadmap: null });
  if (which === "ideas") return Promise.resolve({ roadmap: null, tasks: { ...mockPlan.tasks!, questions: [], tasks: [] } });
  if (which === "none") return Promise.resolve({ roadmap: null, tasks: null });
  return Promise.resolve(mockPlan);
}

/** Opens a terminal in a folder of the project (for a file: its folder). */
export function openTerminalIn(path: string): Promise<void> {
  if (live) return invoke("open_terminal_in", { path });
  console.info("terminal in", path);
  return Promise.resolve();
}

/** A scratch file whose content lies in the project as well (`scratch.rs` `twins`). */
export interface Twin {
  scratch: string;
  project: string;
}

/** Scratch files that lie in the project as well, same name and bytes: for tidying up. */
export function scratchTwins(): Promise<Twin[]> {
  if (live) return invoke("scratch_twins");
  return Promise.resolve(mockScratch.some((f) => f.path === ".scratch/limits.md") ? [{ scratch: ".scratch/limits.md", project: "docs/limits.md" }] : []);
}

/** Moves files or folders of the scratch folder to the trash. */
/** `root`: only if the window still shows that project (a run that may outlast what the window shows). */
export function scratchTrash(paths: string[], root?: string): Promise<void> {
  if (live) return invoke("scratch_trash", { paths, root: root ?? null });
  // A folder takes everything in it along
  mockScratch = mockScratch.filter((f) => !paths.some((p) => f.path === p || f.path.startsWith(`${p}/`)));
  return Promise.resolve();
}

/** Moves a file of the scratch folder into the project (`to` is project-relative); the new path. */
export function scratchMove(from: string, to: string): Promise<string> {
  if (live) return invoke("scratch_move", { from, to });
  // A file, or a folder (a draft) with everything in it
  const moved = (f: WorkFile) => f.path === from || f.path.startsWith(`${from}/`);
  if (!mockScratch.some(moved)) return Promise.reject(`${from}: not in .scratch/`);
  if (to.startsWith(".scratch")) return Promise.reject(`${to}: that is the scratch folder itself`);
  mockScratch = mockScratch.filter((f) => !moved(f));
  // As the backend: a pin of the Workbench stays behind
  mockMarks = { ...mockMarks, kept: (mockMarks.kept ?? []).filter((k) => k !== from && !k.startsWith(`${from}/`)) };
  return Promise.resolve(to);
}

/** A prepared prompt (`prompts.rs`): one Markdown file in `.scratch/prompts/`, named by its file. */
export interface PreparedPrompt {
  name: string;
  /** Project-relative */
  path: string;
  size: number;
  /** Unix milliseconds of the last change */
  modified: number;
  /** The beginning of the text, for its card */
  preview: string;
  /** The session that wrote it; none: the user, here */
  by?: string;
  /** It went to a session: a new one started in tmux, or a running one it was given to */
  started?: { at: number; tmux?: string; session?: string };
  /** The session whose `/clear` it waits for, to start the conversation after it (T124) */
  afterClear?: string;
}

const PROMPTS_DIR = ".scratch/prompts";
type MockPrompt = { text: string; modified: number; by?: string; started?: PreparedPrompt["started"]; afterClear?: string };
const mockPrompts = new Map<string, MockPrompt>([
  ["Split the bridge", { text: "## Goal\n\nSplit `take_in` in `bridge.rs` into one function per event, so each can be tested alone.\n\n## Steps\n\n- Write the tests first, one per event kind, against the behaviour of today\n- Then move each branch of the match into its own function, keeping the names of the events\n  - `PromptSubmitted` first, it is the longest one\n- Nothing else changes\n\n1. Run `cargo test` after every step, not only at the end of it\n", modified: Date.now() - 2 * 3600_000 }],
  ["Error message with the reset time", { text: "Follow-up from the limiter: when a client hits the limit, answer 429 with the time the bucket is full again, in `Retry-After` and in the body.\n", modified: Date.now() - 20 * 60_000, by: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a" }],
  ["Continue the rate limiter", { text: "Continue the per-client rate limit in `src/limiter.rs`. Done: token bucket per client key, config in `limits.toml`. Decided: no global bucket (one noisy client must not slow the others). Open, in order: 1. tests for the refill, 2. the 429 answer with `Retry-After`. Check with `cargo test limiter`.\n", modified: Date.now() - 2 * 60_000, by: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a" }],
  ["Tests for scratch.rs", { text: "Write tests for `twins` with links inside the project.\n", modified: Date.now() - 26 * 3600_000, started: { at: Date.now() - 25 * 3600_000, session: "c41d7e02-5b9f-4a3c-8e21-9d0f1a2b3c4d" } }],
]);
if (!live && new URLSearchParams(window.location.search).get("prompts") === "none") mockPrompts.clear();
const mockPrompt = (name: string, p: MockPrompt): PreparedPrompt => ({ name, path: `${PROMPTS_DIR}/${name}.md`, size: p.text.length, modified: p.modified, preview: p.text.trim().slice(0, 240), by: p.by, started: p.started, afterClear: p.afterClear });
/** The preview has no watcher: a change made here is reported to the other listeners at once */
const promptListeners = new Set<(change: FsChange) => void>();
const promptsChanged = (name: string) => promptListeners.forEach((l) => l({ dirs: [PROMPTS_DIR], paths: [`${PROMPTS_DIR}/${name}.md`] }));

/** The prepared prompts, last changed first; from now on a change to them is reported at once. */
export function promptList(): Promise<PreparedPrompt[]> {
  if (live) return invoke("prompt_list");
  return Promise.resolve([...mockPrompts].map(([n, p]) => mockPrompt(n, p)).sort((a, b) => b.modified - a.modified));
}

/** A prepared prompt's text. */
export function promptRead(name: string): Promise<string> {
  if (live) return invoke("prompt_read", { name });
  const p = mockPrompts.get(name);
  return p ? Promise.resolve(p.text) : Promise.reject(`${name}: not found`);
}

/** Saves a prepared prompt's text. */
export function promptWrite(name: string, text: string): Promise<void> {
  if (live) return invoke("prompt_write", { name, text });
  mockPrompts.set(name, { ...mockPrompts.get(name), text, modified: Date.now() });
  promptsChanged(name);
  return Promise.resolve();
}

/** A new, empty prepared prompt; its name, made unique ("name 2" when taken). */
export function promptCreate(name: string): Promise<string> {
  if (live) return invoke("prompt_create", { name });
  let free = name.trim();
  for (let i = 2; mockPrompts.has(free); i++) free = `${name.trim()} ${i}`;
  mockPrompts.set(free, { text: "", modified: Date.now() });
  return Promise.resolve(free);
}

/** Renames a prepared prompt; the new name. A taken name is refused. */
export function promptRename(from: string, to: string): Promise<string> {
  if (live) return invoke("prompt_rename", { from, to });
  const p = mockPrompts.get(from);
  const name = to.trim();
  if (!p) return Promise.reject(`${from}: not found`);
  if (name !== from && mockPrompts.has(name)) return Promise.reject(`${name}: there is a prompt of that name`);
  mockPrompts.delete(from);
  mockPrompts.set(name, p);
  promptsChanged(name);
  return Promise.resolve(name);
}

/** Moves a prepared prompt to the trash. */
export function promptTrash(name: string): Promise<void> {
  if (live) return invoke("prompt_trash", { name });
  mockPrompts.delete(name);
  promptsChanged(name);
  return Promise.resolve();
}

/** Remembers that a prepared prompt went to a session (a new one in tmux, or a running one); with neither it is ready again. */
export function promptStarted(name: string, to: { tmux?: string; session?: string } | null): Promise<void> {
  if (live) return invoke("prompt_started", { name, tmux: to?.tmux ?? null, session: to?.session ?? null });
  const p = mockPrompts.get(name);
  if (p) mockPrompts.set(name, { ...p, started: to ? { at: Date.now(), ...to } : undefined });
  promptsChanged(name);
  return Promise.resolve();
}

/** A prepared prompt to go on with in the terminal of `session` after `/clear` there (T124); `null` takes it back. */
export function promptAfterClear(name: string, session: string | null): Promise<void> {
  if (live) return invoke("prompt_after_clear", { name, session });
  const p = mockPrompts.get(name);
  if (p) mockPrompts.set(name, { ...p, afterClear: session ?? undefined });
  promptsChanged(name);
  return Promise.resolve();
}

/** Calls back after a change in the prepared prompts' folder (apart from `onFsChanged`, see `watch.rs`). */
export function onPromptsChanged(callback: (change: FsChange) => void): () => void {
  if (live) {
    const unlisten = listen<FsChange>("prompts_changed", (event) => callback(event.payload));
    return () => void unlisten.then((stop) => stop());
  }
  promptListeners.add(callback);
  return () => void promptListeners.delete(callback);
}

/** Calls back after changes on disk; returns the function that stops listening. */
export function onFsChanged(callback: (change: FsChange) => void): () => void {
  if (live) {
    const unlisten = listen<FsChange>("fs_changed", (event) => callback(event.payload));
    return () => void unlisten.then((stop) => stop());
  }
  // Sample data: report the files flagged in the mock tree once
  const timer = setTimeout(() => {
    const paths = mockTree.flatMap((n) => leaves(n)).filter((f) => f.ai).map((f) => f.path);
    callback({ dirs: [], paths });
  }, 0);
  return () => clearTimeout(timer);
}

const MOCK_PATH =
  new URLSearchParams(window.location.search).get("project") ?? "/home/me/projects/acme/acme-orbit-api";
// The default is the project of the sample list, so the preview marks it there and its sessions are not
// listed again as waiting "in other projects"

/** Sample project info for any path; the file list stays the sample tree. */
function mockInfo(path: string): ProjectInfo {
  const home = path.match(/^\/home\/[^/]+/)?.[0] ?? "/home/you";
  const parts = path.slice(home.length).split("/").filter(Boolean);
  const crumbs = [{ label: "~", path: home }];
  parts.forEach((label, i) => crumbs.push({ label, path: `${home}/${parts.slice(0, i + 1).join("/")}` }));
  return {
    name: parts.at(-1) ?? "you",
    path,
    root: ["~", ...parts].join("/"),
    crumbs,
  };
}

/** Status of every repository in the project; `rescan` looks for repositories again. */
/** `?git=none`: the project folder is no repository yet (offers git init; pictures of the manual) */
const withoutGit = new URLSearchParams(window.location.search).get("git") === "none";
/** `?git=one`: only the repository of the project folder (Changes shows it directly, U10.3) */
const oneRepo = new URLSearchParams(window.location.search).get("git") === "one";

export function gitStatus(rescan: boolean): Promise<RepoStatus[]> {
  if (live) return invoke("git_status", { rescan });
  if (withoutGit) return Promise.resolve([]);
  const files = mockTree
    .flatMap((n) => leaves(n))
    .filter((f) => f.git)
    .map((f) => ({ path: f.path, state: f.git!, staged: f.git === "A", dir: false }));
  const sub = (path: string, branch: string, changed: string[]): RepoStatus => ({
    path,
    name: path,
    outer: false,
    prefix: "",
    worktreeOf: path === "fixtures" ? "orbit-api" : null,
    branch,
    head: path ? `${path}0`.padEnd(40, "0") : MOCK_ROOT_HEAD,
    upstream: `origin/${branch}`,
    remotes: ["origin"],
    ahead: changed.length ? 1 : 0,
    behind: 0,
    files: changed.map((p) => ({ path: `${path}/${p}`, state: "M", staged: false, dir: false })),
    ignored: path ? [] : ["target", "Cargo.lock"],
    error: null,
  });
  return Promise.resolve([
    // Two commits not pushed yet, so the preview shows the numbers in the file column and the git actions
    { ...sub("", mockProject.branch, []), name: mockProject.name, files, ahead: 2 },
    ...(oneRepo ? [] : [sub("fixtures", "main", []), sub("docs", "gh-pages", ["api.md"])]),
  ]);
}

export interface ActionResult {
  ok: boolean;
  /** What git printed, both streams */
  output: string;
}

/** Runs exactly these git arguments in a repository (by project-relative path). */
export function gitAction(repo: string, args: string[]): Promise<ActionResult> {
  if (live) return invoke("git_action", { repo, args });
  const output = args[0] === "push" ? "To github.com:you/repo.git\n   1a2b3c4..5d6e7f8  main -> main" : "";
  mockRun(`git ${args.join(" ")}`, [repo || mockProject.name], output);
  return new Promise((resolve) => setTimeout(() => resolve({ ok: true, output }), 400));
}

/** Makes the project folder a git repository (`git init -b main`); only for a project without one. */
export function gitInit(): Promise<ActionResult> {
  if (live) return invoke("git_init");
  mockRun("git init -b main", [mockProject.name], "Initialized empty Git repository");
  return new Promise((resolve) => setTimeout(() => resolve({ ok: true, output: "" }), 400));
}

export interface Commit {
  hash: string;
  short: string;
  /** Unix seconds, author date */
  at: number;
  author: string;
  /** The author is the Git identity configured here */
  byYou: boolean;
  subject: string;
  /** The body without trailers, for reading */
  body: string;
  /** The whole message as written, trailers included, for editing */
  message: string;
  /** On no remote (or there is no remote): its message can still be changed */
  local: boolean;
  /** The co-author that marks it as made with an assistant, if any */
  assistant: string | null;
  files: number;
  insertions: number;
  deletions: number;
  /** On no remote yet */
  unpushed: boolean;
  merge: boolean;
  /** The first commit: it has no parent */
  root: boolean;
}

export interface RepoLog {
  /** Project-relative path of the repository */
  path: string;
  commits: Commit[];
  error: string | null;
}

export interface Patch {
  /** Unified diff; untracked files appear as new files */
  text: string;
  /** The text was cut at its size limit; `changes` is complete nevertheless */
  truncated: boolean;
  /** Every changed file, with the renames and moves Git recognised */
  changes: Change[];
  /** Folders that did not exist before and do now (repository-relative) */
  newDirs: string[];
  /** Folders that existed before and do not any more */
  goneDirs: string[];
}

/** One changed file as `git diff --raw --numstat` reports it; paths are repository-relative. */
export interface Change {
  path: string;
  /** The old path of a rename, the source of a copy */
  from: string | null;
  /** A added, D deleted, M modified, R renamed, C copied, T type changed */
  status: "A" | "D" | "M" | "R" | "C" | "T";
  /** How similar a renamed or copied file is to its source, in percent */
  similarity: number | null;
  /** `100644` file, `100755` executable, `120000` link, `160000` repository, `000000` none */
  oldMode: string;
  newMode: string;
  /** Lines; null for binary files */
  added: number | null;
  removed: number | null;
}

/** The latest commits of the given repositories. */
export function gitHistory(repos: string[]): Promise<RepoLog[]> {
  if (live) return invoke("git_history", { repos });
  return Promise.resolve(repos.map((path) => ({ path, commits: mockCommits(path), error: null })));
}

/** Uncommitted changes of one repository, as a patch. */
export function gitWorkingDiff(repo: string): Promise<Patch> {
  if (live) return invoke("git_working_diff", { repo });
  return Promise.resolve(repo === "docs" ? mockPatch(MOCK_DOCS_PATCH) : mockPatch(MOCK_PATCH, MOCK_MOVES));
}

/** What is uncommitted in a project, whether a window shows it or not. */
export interface ProjectWork {
  repos: RepoStatus[];
  snapshots: Snapshot[];
  /** The working diff of each repository with changes, by its project-relative path */
  patches: Record<string, Patch>;
}

export async function projectWork(project: string): Promise<ProjectWork> {
  if (live) return invoke("project_work", { project });
  const repos = await gitStatus(false);
  const dirty = repos.filter((r) => r.files.length > 0).map((r) => r.path);
  const patches = await Promise.all(dirty.map(async (path) => [path, await gitWorkingDiff(path)] as const));
  return { repos, snapshots: await gitSnapshots(repos.map((r) => r.path)), patches: Object.fromEntries(patches) };
}

/** What one commit changed, as a patch. */
export function gitCommitDiff(repo: string, hash: string): Promise<Patch> {
  if (live) return invoke("git_commit_diff", { repo, hash });
  return Promise.resolve(mockPatch(MOCK_PATCH, MOCK_MOVES));
}

/**
 * The working tree of a repository, kept before an assistant wrote for the first time in a turn,
 * and again when the turn was over.
 */
export interface Snapshot {
  /** Project-relative path of the repository */
  repo: string;
  hash: string;
  short: string;
  /** Unix seconds */
  at: number;
  /** What it was taken before, e.g. the prompt of the turn */
  label: string;
  /** The assistant session that was about to write */
  session: string | null;
  /** The first thing it was about to do, e.g. `Edit src/main.rs` */
  tool: string | null;
  /** Taken before going back to another snapshot */
  back: boolean;
  /** The commit that was checked out when it was taken */
  parent: string | null;
  /** For the end of a turn: the snapshot the turn began at */
  turnFrom: string | null;
  /** For the end of a turn: what the assistant said last, as it said it */
  report: string | null;
}

/** Snapshots of the given repositories, newest first. */
export function gitSnapshots(repos: string[]): Promise<Snapshot[]> {
  if (live) return invoke("git_snapshots", { repos });
  const now = Math.floor(Date.now() / 1000);
  const [b, c] = ["3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a", "c41d7e02-5b9f-4a3c-8e21-9d0f1a2b3c4d"];
  const snap = (name: string, ago: number, label: string, session: string, more: Partial<Snapshot>): Snapshot => ({
    repo: "",
    hash: name.padEnd(40, "0"),
    short: `${name}00`.slice(0, 7),
    at: now - ago,
    label,
    session,
    tool: null,
    back: false,
    parent: MOCK_ROOT_HEAD,
    turnFrom: null,
    report: null,
    ...more,
  });
  return Promise.resolve(
    repos.includes("")
      ? [
          // Since the last commit (4 minutes ago): turns in a row, to show how many of them fold
          snap("snap9", 40, "After: Name the limiter settings consistently", c, { turnFrom: "snap8".padEnd(40, "0") }),
          snap("snap8", 90, "After: Log rejected requests", b, { turnFrom: "snap7".padEnd(40, "0") }),
          snap("snap7", 140, "After: Read the burst size from the config", c, { turnFrom: "snap6".padEnd(40, "0") }),
          snap("snap6", 190, "After: Explain the limiter in the README", b, { turnFrom: "snap5".padEnd(40, "0") }),
          snap("snap5", 220, "Before: Explain the limiter in the README", b, { tool: "Edit README.md" }),
          snap("snap4", 300, "After: Add a per-client rate limit to the orders endpoint.", b, {
            turnFrom: "snap3".padEnd(40, "0"),
            report:
              "The orders endpoint now has a per-client rate limit.\n\n- New middleware `src/middleware/rate_limit.rs`: a token bucket per client, 20 requests per second, bursts up to 40.\n- `src/routes/orders.rs` uses it.\n- `tests/rate_limit.rs` covers refill, burst and rejection.\n\nOne test fails: `burst_refills_fractionally`. The refill uses whole seconds; I left that for you to decide.",
          }),
          snap("snap3", 600, "Before: Add a per-client rate limit to the orders endpoint.", b, { tool: "Write src/middleware/rate_limit.rs" }),
          snap("snap2", 840, "After: Tighten the config defaults", c, { turnFrom: "snap1".padEnd(40, "0"), report: "Tightened the defaults in `src/config.rs`: the rate limit is read from the environment and falls back to 20." }),
          snap("snap1", 900, "Before: Tighten the config defaults", c, { tool: "Edit src/config.rs" }),
        ]
      : [],
  );
}

/** What changed since a snapshot, as a patch. */
export function gitSnapshotDiff(repo: string, hash: string): Promise<Patch> {
  if (live) return invoke("git_snapshot_diff", { repo, hash });
  return Promise.resolve(mockPatch(MOCK_PATCH, MOCK_MOVES));
}

/** Puts the working tree back as it was in a snapshot; the present is kept as one before. */
export function gitRestoreSnapshot(repo: string, hash: string): Promise<void> {
  if (live) return invoke("git_restore_snapshot", { repo, hash });
  mockRun(`git restore --source=${hash.slice(0, 7)} --worktree -- .`, [repo]);
  return Promise.resolve();
}

/** Puts one file (repository-relative) back as it was in a snapshot; the present is kept as one before. */
export function gitRestoreFile(repo: string, hash: string, path: string): Promise<void> {
  if (live) return invoke("git_restore_file", { repo, hash, path });
  mockRun(`git restore --source=${hash.slice(0, 7)} --worktree -- ${path}`, [repo]);
  return Promise.resolve();
}

/** The latest commits that changed one file (repository-relative), newest first. */
export function gitFileLog(repo: string, path: string): Promise<Commit[]> {
  if (live) return invoke("git_file_log", { repo, path });
  return Promise.resolve(mockCommits(repo).slice(1, 3));
}

/** Calls back after a snapshot was taken. */
export function onSnapshotTaken(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("snapshot_taken", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** A comment for the assistant: a line that begins with `@ai`, or with a comment that does (`<!-- @ai …`, `// @ai …`, `# @ai …`). */
export interface Marker {
  /** Project-relative */
  path: string;
  line: number;
  /** What it says, without the marker syntax */
  text: string;
  /** Done since the last commit: ticked (`@ai#erledigt`) or gone after it was seen open; its line is where it was */
  done?: boolean;
  /** Deleted in a turn of this session */
  by?: string;
}

/** Writes `text` as an `@ai` comment over a line, in the comment form of the file's language (E6); the comment's line. */
export function writeAiComment(path: string, line: number, code: string, text: string): Promise<number> {
  if (live) return invoke("write_ai_comment", { path, line, code, text });
  return /\.(png|bin|lock)$/.test(path) ? Promise.reject(`${path}: CodeDeck does not know how comments are written in this kind of file`) : Promise.resolve(line);
}

/** Takes an open `@ai` comment with this text out of the file again (withdrawn or changed in Dirq). */
export function removeAiComment(path: string, text: string): Promise<void> {
  if (live) return invoke("remove_ai_comment", { path, text });
  return Promise.resolve();
}

export function findMarkers(): Promise<Marker[]> {
  if (live) return invoke("find_markers");
  return Promise.resolve([
    { path: "docs/api.md", line: 4, text: "Name the header that says when to retry" },
    { path: "docs/api.md", line: 19, text: "Example for a held order" },
    { path: "docs/limits.md", line: 2, text: "Shorter; one table instead of the list" },
    { path: "src/middleware/rate_limit.rs", line: 12, text: "Explain the burst" },
    { path: "docs/api.md", line: 11, text: "Say what 429 means", done: true, by: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a" },
    { path: "src/middleware/rate_limit.rs", line: 40, text: "Name the bucket after the client", done: true, by: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a" },
    { path: "src/middleware/rate_limit.rs", line: 72, text: "Window as a constant", done: true, by: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a" },
    { path: "docs/limits.md", line: 8, text: "Link the config page", done: true },
  ]);
}

/** What a coding tool, or one of its sessions, lets CodeDeck do. The interface offers only this. */
export interface Capabilities {
  /** It reports each step as it happens, so working / waiting / done is known */
  liveStatus: boolean;
  /** It reports before it writes, so a snapshot can be taken first */
  beforeWrite: boolean;
  /** Text can be given to a session when it starts */
  startRules: boolean;
  /** Its logs tell of sessions CodeDeck did not hear from */
  pastSessions: boolean;
  /** It tells how much of the account's allowance is used */
  usage: boolean;
  /** Its desktop app keeps profiles; CodeDeck can make one and start the app with it */
  desktopProfiles: boolean;
  /** CodeDeck can start and continue its sessions (in tmux) */
  launch: boolean;
  /** Sessions it keeps in the background can be joined in a terminal */
  background: boolean;
  /** A session reachable remotely can be shown in its desktop app */
  desktop: boolean;
  /** A session can be started so that it only reads (a reviewer) */
  readOnly: boolean;
  /** A session can run as a report: without a window, only reading, to its answer (the second opinion) */
  report: boolean;
  /** A session can be led from CodeDeck: prompts, answers and its questions in the deck (docs/GESPRAECH.md) */
  converse: boolean;
  /** A message can go into a running turn of a session led from the deck (`Conversation::interjects`) */
  interject: boolean;
}

/** A way into a session: its desktop app, or a terminal (attached to tmux, joining it in the background, or its own window to the front) */
export type Door = "desktop" | "tmux" | "attach" | "window" | "browser" | "deck";
/** What can be done to a session's process from CodeDeck */
type SessionAction = "continue" | "restart" | "stop" | "toDeck" | "toTerminal";

export const isTerminalDoor = (d: Door) => d === "tmux" || d === "attach" || d === "window";

/** A coding tool CodeDeck supports. Its names are the only place texts take a tool's name from. */
export interface HarnessInfo {
  id: string;
  /** In sentences, e.g. "Claude Code" */
  name: string;
  /** Where space is short, e.g. "Claude" */
  shortName: string;
  capabilities: Capabilities;
  /** Where in the tool the user approves new hooks; without it they run as soon as they are set */
  hookReview?: string | null;
  /** What connecting changes besides the hooks, a sentence in English (the key of its translation) */
  connectAlso?: string | null;
  /** Its signs for project and account marks, the main one first: each the inside of a 24×24 SVG of round strokes */
  icons?: string[];
}

/** A coding assistant session working in the project, as it reported or as its log tells. */
export interface Session {
  id: string;
  /** The role it was started in (`reviewer`); `null` for a session without one */
  role: string | null;
  /** `id` of the tool it runs in, see `AssistantState.harnesses` */
  harness: string;
  /** What is possible with this session; less than its tool's while it is known from its log only */
  capabilities: Capabilities;
  /** Index of its colour (`--color-session-<n>`), the same wherever the session shows up */
  color: number;
  /** A letter or a few characters to tell it apart at a glance */
  short: string;
  /** Where it runs: project-relative (`""` is the root), or absolute outside the project */
  cwd: string;
  /** Where it was started, in the same form: the project it belongs to, whatever it changes into later */
  home?: string | null;
  /** Another project's (started above this one, or in a listed project below it): it may touch this one,
   *  but never waits for you here */
  foreign?: boolean;
  /** It needs you: it asks, or its turn is over (seen or not). Decided by the backend only */
  needs?: "asks" | "done" | null;
  /** The tool's account it runs in, if it told: the usage is the account's */
  account?: string | null;
  /** working; waiting for an answer or a permission; idle: its turn is over; ended */
  status: "working" | "waiting" | "idle" | "ended";
  /** Unix milliseconds */
  started: number;
  last: number;
  /** The latest prompt, shortened */
  prompt: string | null;
  prompts: number;
  /** The title the user gave it in CodeDeck, else the one the tool gave it */
  title: string | null;
  /** The title is the user's */
  renamed: boolean;
  /** The model of its latest answer, as it is shown */
  model: string | null;
  /** How full its context is: from its log after a turn, from its status line while it works; `null`: not known */
  context: SessionContext | null;
  /** What it is waiting for */
  message: string | null;
  /** What it is doing or did last, e.g. `Write docs/api.md` */
  step: string | null;
  /** Unix milliseconds: when its latest turn ended, as it reported; `null` while it works and for a session that never reported */
  turnDone: number | null;
  /** What still ran in the background when that turn ended, as its tool said */
  background?: { id: string; kind: string; text: string }[];
  /** That turn is over only for now: the end of what runs wakes it, so it does not need you yet (for ten minutes at most) */
  goesOn?: boolean;
  /** Its account's limit cut that turn off: it is over, its work is not */
  cutOff?: boolean;
  /** The user saw its finished turn (went into it, opened the turn, put it aside): it waits no longer. Starts over with the next turn */
  seen: boolean;
  /** What it said at the end of its latest turn, plain and shortened; `null` while it works */
  report: string | null;
  /** The session it was split off from when that one was sent to the background */
  continues: string | null;
  /** It was sent to the background: the session that goes on with its conversation there */
  movedTo: string | null;
  /** Where its running turn began: the snapshot per repository it was about to write in; empty between turns */
  turn: { repo: string; hash: string }[];
  /** Files it wrote, project-relative, newest first */
  touched: { path: string; at: number }[];
  /** Where it runs, as its latest message said; missing for a session known from its log only */
  place?: Place | null;
  /** Its process still runs; `null`/missing when that is not known (known from its log only) */
  alive?: boolean | null;
  /** The ways into it that work now, the default first (double click, the card's main button); decided by the backend */
  doors: Door[];
  /** What can be done to its process now */
  actions: SessionAction[];
  /** Why a running session has no way in: no terminal program, or its own terminal window cannot be raised here */
  noDoor: "noTerminal" | "ownTerminal" | null;
  /** Why an ended session has no "Continue": its tool cannot, tmux is missing, or no terminal to join it in the background */
  noContinue?: "noTool" | "noTmux" | "noTerminal" | null;
  /** Why a running session cannot move between the deck and its terminal now: it works, or CodeDeck did not start it */
  noMove?: "working" | "outside" | null;
}

/** Where a session runs. Only observed so far; groundwork for starting and finding sessions (`docs/SITZUNGEN.md`) */
interface Place {
  /** The tool's process */
  pid: number | null;
  /** When that process started (clock ticks since boot), so that a reused process id is not taken for it */
  since: number | null;
  /** The tmux pane, and the name of its tmux session once known */
  tmux: { pane: string; session: string | null } | null;
  /** The id CodeDeck gave it when it started it itself */
  launched: string | null;
  /** A link that reaches it from another device or the browser, while it is reachable there */
  remote: string | null;
  /** It runs in the background, hosted by its tool without a terminal: the handle to join it with */
  background?: string | null;
}

/** One limit of an account: its length, the percentage used (it can pass 100) and when it starts over. */
export interface UsageWindow {
  /** The length of the whole stretch: 300 for five hours, 10080 for a week, 43200 for 30 days */
  minutes: number;
  used: number;
  /** Unix seconds; 0 when the tool names no reset because nothing of it is used yet */
  resetsAt: number;
  /** The group of models whose allowance it is (`UsageGroup.id`); missing: the whole account's */
  group?: string | null;
}

/** Models that share their own limits within an account. */
export interface UsageGroup {
  id: string;
  /** As the tool says it */
  name: string;
  /** The models in it, as the tool names them */
  models: string[];
}

/** What a tool last stated about one account's allowance (step 2.4); nothing here is estimated. */
export interface AccountUsage {
  /** The tool's account: its configuration folder, as `Connection.dir` says */
  account: string;
  /** Every limit it has, shortest first */
  limits: UsageWindow[];
  /** The groups of its limits, when its tool has more than the account's own */
  groups?: UsageGroup[];
  /** Unix milliseconds */
  seen: number;
}

export interface AssistantState {
  /** The project it tells of (path); missing in the preview */
  root?: string;
  /** ▶ can start a session of this project here: its tool starts sessions and tmux is there */
  canStart: boolean;
  /** An event arrived since this window started */
  heard: boolean;
  /** How much of each account's allowance is used, as the tools last stated it */
  usage: AccountUsage[];
  /** The tools CodeDeck supports, the default one first */
  harnesses: HarnessInfo[];
  /** `id` of the project's tool: the one its sessions start with, else its newest session's, else the default */
  harness: string;
  /** In the order they came in, the newest first: a session keeps its place */
  sessions: Session[];
  /** Colour, short name and title of every session remembered for the project, also those no longer listed */
  /** `styled`: the user chose its colour or short name, which can be reset */
  identities: { id: string; color: number; short: string; title: string | null; styled?: boolean }[];
  /** The session that got the start rules last, and when */
  ruled: { session: string; at: number } | null;
  /** What the project's sessions left outside it (2.2) */
  found: Found;
  /** The project's handovers, oldest first (docs/ARBEITSMODI.md 3) */
  handovers: Handover[];
}

/** How full a session's context is (docs/ARBEITSMODI.md 4.2). */
export interface SessionContext {
  /** Tokens in the context with the latest answer */
  used: number;
  /** Its model's context window, where the tool says it; `null`: not known, then no share is shown */
  window: number | null;
}

/** Where a handover stands: given to a new session, on the clipboard for a running one, taken on, answered, gone on, let go. */
export type HandoverStage = "given" | "pasting" | "working" | "answered" | "returned" | "dropped";

/** Work gone with a request to a session in a role, and its result (docs/ARBEITSMODI.md 3). */
export interface Handover {
  /** The request file's name without `.md` */
  id: string;
  at: number;
  /** `review`, `recheck`, `plan`, `checkPlan`, `build`, `accept`, `relieve`, `return` */
  kind: string;
  role: string | null;
  /** What it is about, in the user's language */
  subject: string;
  /** What the work is for, in the user's words */
  purpose: string | null;
  /** The session whose work it is */
  from: string | null;
  /** The session that takes it: its id, or the id CodeDeck gave it until it reports */
  to: string | null;
  /** The request file, project-relative */
  file: string;
  /** The result file, once kept */
  result: string | null;
  stage: HandoverStage;
  returnedTo: string | null;
  changed: number;
  /** Its session runs as a report, without a window */
  report?: boolean;
}

/** Files left outside the project and pages published elsewhere, by the project's sessions. */
interface Found {
  /** Only files that are still there, newest first */
  outside: OutsideFile[];
  pages: PublishedPage[];
}

export interface OutsideFile {
  /** Absolute */
  path: string;
  session: string;
  /** Unix milliseconds of the write */
  at: number;
  /** Project-relative path of the copy in the scratch folder, once fetched */
  fetched: string | null;
  size: number;
  modified: number;
}

export interface PublishedPage {
  url: string;
  title: string;
  session: string;
  /** Unix milliseconds: when the session last named it */
  at: number;
}

const MOCK_CAPABILITIES: Capabilities = { liveStatus: true, beforeWrite: true, startRules: true, pastSessions: true, usage: true, desktopProfiles: true, launch: true, background: true, desktop: true, readOnly: true, report: true, converse: true, interject: true };

/** A second tool for the preview (`?tool=minimal`, docs/SITZUNGEN-PRUEFUNG.md K7): no start, no desktop
 *  app, no live status. Nothing it cannot do may be offered; the project then runs with it. */
const MINIMAL: Capabilities = { liveStatus: false, beforeWrite: false, startRules: false, pastSessions: true, usage: false, desktopProfiles: false, launch: false, background: false, desktop: false, readOnly: false, report: false, converse: false, interject: false };
/** Codex as its adapter declares it: no desktop app, nothing in the background. */
const CODEX: Capabilities = { ...MOCK_CAPABILITIES, desktopProfiles: false, background: false, desktop: false, converse: false, interject: false };
const withMinimal = new URLSearchParams(window.location.search).get("tool") === "minimal";

/** The mock's stand-in for `doors.rs` `ways`: what is offered for a session on the preview's computer. */
function mockWays(s: Session, p: Platform): Pick<Session, "doors" | "actions" | "noDoor" | "noContinue" | "noMove"> {
  // `?deck=ask`: the session that asks is led from the deck, its question at the end of its conversation (T113)
  // (in the overview also a finished one of another project, "x1")
  if (mockDeckAsk && (s.id === MOCK_DECK_ASKS || s.id === "x1") && s.status !== "ended") return { doors: ["deck"], actions: ["toTerminal", "stop"], noDoor: null };
  if (mockLimit !== null && s.cutOff) return { doors: ["deck"], actions: ["toTerminal", "stop"], noDoor: null };
  const c = s.capabilities;
  const background = !!s.place?.background;
  const over = s.status === "ended" || s.alive === false || (!c.liveStatus && s.alive !== true);
  const moved = !!s.movedTo;
  const none = { doors: [] as Door[], actions: [] as SessionAction[], noDoor: null };
  if (over) {
    const can = background ? c.background && !!p.terminal : c.launch && !!p.tmux;
    const noContinue = can || moved ? null : background ? (c.background ? "noTerminal" : "noTool") : c.launch ? "noTmux" : "noTool";
    const elsewhere: SessionAction[] = !background && c.converse ? ["toDeck"] : [];
    return { ...none, actions: can && !moved ? ["continue", ...elsewhere] : [], noContinue } as ReturnType<typeof mockWays>;
  }
  if (moved || !s.place) return none;
  const place = s.place;
  const doors: Door[] = place.remote ? [c.desktop ? "desktop" : "browser"] : [];
  const door: Door | null = background ? (c.background && p.terminal ? "attach" : null) : place.tmux ? (p.terminal ? "tmux" : null) : place.pid != null && p.raiseWindows ? "window" : null;
  if (door) doors.push(door);
  const noDoor = door ? null : background || place.tmux ? (p.terminal ? null : "noTerminal") : place.pid != null ? "ownTerminal" : null;
  const ours = !!place.launched && !!place.tmux?.session && s.status !== "working";
  const actions: SessionAction[] = ours ? [...(c.launch && p.tmux ? (["restart", ...(c.converse ? (["toDeck"] as const) : [])] as const) : []), "stop"] : [];
  const started = !!place.launched && !!place.tmux?.session;
  const noMove = background || !c.launch || !c.converse || !p.tmux ? null : !started ? "outside" : s.status === "working" ? "working" : null;
  return { doors, actions, noDoor, noMove };
}

// The signs the two adapters bring (`Harness::icon`), as they send them
const MOCK_SIGNS = [
  ['<path d="M12 2v6.5"/><path d="M12 15.5V22"/><path d="M2 12h6.5"/><path d="M15.5 12H22"/><path d="m6.7 6.7 2.6 2.6"/><path d="m14.7 14.7 2.6 2.6"/><path d="m17.3 6.7-2.6 2.6"/><path d="m9.3 14.7-2.6 2.6"/>'],
  ['<path d="M7 19A5 5 0 0 1 5.73 9.16A6.8 6.8 0 0 1 19.22 9.52A5 5 0 0 1 17 19Z"/><path d="m8 10.5 3 3-3 3"/><path d="M13 16.5h3.5"/>', '<path d="M12 3A8 8 0 0 1 12 16A8 8 0 0 1 12 3M20.66 18A8 8 0 0 1 9.4 11.5A8 8 0 0 1 20.66 18M3.34 18A8 8 0 0 1 14.6 11.5A8 8 0 0 1 3.34 18"/>'],
  ['<rect x="7" y="3" width="10" height="8" rx="1.5"/><path d="M9 14.5v2"/><path d="M12 14v4"/><path d="M15 14.5v2"/><path d="M4 21h16"/>', '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 15a8 6 0 0 0 16 0"/>'],
];

const mockAssistant: AssistantState = {
  canStart: true,
  heard: true,
  // One account at an easy pace, one that would use its week up before the reset
  usage: [
    { account: "/home/me/.claude", limits: [{ minutes: 300, used: 38, resetsAt: Math.floor(Date.now() / 1000) + 4 * 3600 }, { minutes: 10080, used: 31, resetsAt: Math.floor(Date.now() / 1000) + 4 * 86400 }], seen: Date.now() - 20_000 },
    { account: "/home/me/.claude-private", limits: [{ minutes: 300, used: 86, resetsAt: Math.floor(Date.now() / 1000) + 3 * 3600 }, { minutes: 10080, used: 48, resetsAt: Math.floor(Date.now() / 1000) + 3 * 86400 }], seen: Date.now() - 90_000 },
    // Codex on a plan with one limit over 30 days
    { account: "/home/me/.codex", limits: [{ minutes: 43200, used: 12, resetsAt: Math.floor(Date.now() / 1000) + 20 * 86400 }], seen: Date.now() - 60_000 },
  ],
  harnesses: [
    { id: "claude", name: "Claude Code", shortName: "Claude", capabilities: MOCK_CAPABILITIES, icons: MOCK_SIGNS[0] },
    { id: "codex", name: "Codex CLI", shortName: "Codex", capabilities: CODEX, icons: MOCK_SIGNS[1], hookReview: "/hooks", connectAlso: "It also adds the session's id to the terminal's title in config.toml (tui.terminal_title, kept as it was otherwise), by which CodeDeck finds the terminal a session runs in." },
    // Antigravity: one account, connected through hooks and its title command
    { id: "agy", name: "Antigravity CLI", shortName: "Antigravity", capabilities: CODEX, icons: MOCK_SIGNS[2], connectAlso: "It also sets the terminal's title command in settings.json (a title command of yours keeps running): through it CodeDeck hears when a session waits for you, when a turn was stopped, and the account's allowance." },
    ...(withMinimal ? [{ id: "minimal", name: "Minimal Tool", shortName: "Minimal", capabilities: MINIMAL }] : []),
  ],
  // `?tool=codex`: the project runs with Codex
  harness: withMinimal ? "minimal" : new URLSearchParams(window.location.search).get("tool") === "codex" ? "codex" : "claude",
  sessions: [
    {
      id: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a",
      role: null,
      harness: "claude",
      account: "/home/me/.claude",
      doors: [],
      actions: [],
      noDoor: null,
      capabilities: MOCK_CAPABILITIES,
      color: 1,
      short: "B",
      renamed: false,
      cwd: "",
      status: "working",
      started: Date.now() - 20 * 60_000,
      last: Date.now() - 5_000,
      prompt: "Held orders in the fixture should not count against the limit.",
      prompts: 2,
      title: "Per-client rate limit for orders",
      model: "Opus 5.5",
      context: null,
      message: null,
      step: "Edit tests/rate_limit.rs",
      turnDone: null,
      seen: false,
      continues: null,
      movedTo: null,
      report: null,
      // Its second turn runs; it began where the first one ended
      turn: [{ repo: "", hash: "snap4".padEnd(40, "0") }],
      touched: [
        { path: "tests/rate_limit.rs", at: Date.now() - 40_000 },
        { path: "src/middleware/rate_limit.rs", at: Date.now() - 120_000 },
        { path: ".scratch/bench-results.csv", at: Date.now() - 24 * 60_000 },
        { path: ".scratch/bench_limiter.py", at: Date.now() - 25 * 60_000 },
      ],
      place: { pid: 48211, since: 991_204, tmux: { pane: "%3", session: "orbit-api" }, launched: "b7k-mock", remote: "https://claude.ai/code/session_01MockB7Kq" },
    },
    {
      id: "b07e11d4-6c3a-4f2e-8d90-1a2b3c4d5e6f",
      role: null,
      harness: "claude",
      account: "/home/me/.claude-private",
      doors: [],
      actions: [],
      noDoor: null,
      capabilities: MOCK_CAPABILITIES,
      color: 0,
      short: "A",
      renamed: false,
      cwd: "docs",
      status: "waiting",
      started: Date.now() - 50 * 60_000,
      last: Date.now() - 3 * 60_000,
      prompt: "Document the limiter",
      prompts: 1,
      title: "Limiter documentation",
      model: "Sonnet 5.5",
      context: null,
      message: "Claude needs your permission to use Bash",
      step: "Bash cargo test --all -- --nocapture",
      turnDone: null,
      seen: false,
      continues: null,
      movedTo: null,
      report: null,
      turn: [],
      touched: [{ path: "docs/api.md", at: Date.now() - 4 * 60_000 }],
      place: { pid: 50377, since: 1_002_310, tmux: null, launched: null, remote: null },
    },
    {
      id: "c41d7e02-5b9f-4a3c-8e21-9d0f1a2b3c4d",
      role: null,
      harness: "claude",
      account: "/home/me/.claude",
      doors: [],
      actions: [],
      noDoor: null,
      capabilities: MOCK_CAPABILITIES,
      color: 2,
      short: "C",
      renamed: false,
      // A session of the umbrella project above: shown with a ring at the badge
      cwd: "/home/me/projects/acme",
      status: "idle",
      started: Date.now() - 70 * 60_000,
      last: Date.now() - 6 * 60_000,
      prompt: "Tighten the config defaults",
      prompts: 3,
      title: "Config defaults",
      model: "Sonnet 5.5",
      context: { used: 84_000, window: 200_000 },
      message: null,
      step: "Edit src/config.rs",
      turnDone: Date.now() - 6 * 60_000,
      seen: false,
      continues: null,
      movedTo: null,
      report: "Defaults now come from the environment, with the old values as fallback. README and the config tests are updated. Still open: the migration note for existing deployments.",
      turn: [],
      touched: [{ path: "src/config.rs", at: Date.now() - 7 * 60_000 }],
    },
    {
      id: "d92a0b13-7c4e-4d5f-9a6b-0e1f2a3b4c5d",
      role: null,
      harness: "claude",
      account: "/home/me/.claude",
      doors: [],
      actions: [],
      noDoor: null,
      // Known from its log only: nothing that needs it to report
      capabilities: { ...MOCK_CAPABILITIES, liveStatus: false, beforeWrite: false },
      color: 3,
      short: "D",
      renamed: false,
      cwd: "",
      status: "idle",
      started: Date.now() - 20 * 3600_000,
      last: Date.now() - 19 * 3600_000,
      prompt: "Sketch the project layout",
      prompts: 0,
      title: "Initial project layout",
      model: "Opus 5.5",
      context: null,
      message: null,
      step: null,
      turnDone: null,
      seen: false,
      continues: null,
      // Sent to the background: it goes on there as E
      movedTo: "e5b81c24-9d3a-4e7f-8c12-3a4b5c6d7e8f",
      report: "The layout stands: src/ for the service, tests/ beside it, docs/ for the API. Next would be the first endpoint.",
      turn: [],
      touched: [],
    },
    {
      // Sent to the background (no terminal): its turn ended with a question the tool recorded
      id: "e5b81c24-9d3a-4e7f-8c12-3a4b5c6d7e8f",
      role: null,
      harness: "claude",
      account: "/home/me/.claude-private",
      doors: [],
      actions: [],
      noDoor: null,
      capabilities: MOCK_CAPABILITIES,
      color: 4,
      short: "E",
      renamed: false,
      cwd: "",
      status: "waiting",
      started: Date.now() - 18 * 3600_000,
      last: Date.now() - 9 * 60_000,
      prompt: "Go on with the first endpoint",
      prompts: 1,
      title: "Initial project layout",
      model: "Opus 5.5",
      context: null,
      message: "Shall I make a first commit, or do you want to try the app yourself first?",
      step: null,
      turnDone: Date.now() - 9 * 60_000,
      seen: false,
      continues: "d92a0b13-7c4e-4d5f-9a6b-0e1f2a3b4c5d",
      movedTo: null,
      report: null,
      turn: [],
      touched: [{ path: "src/routes/orders.rs", at: Date.now() - 12 * 60_000 }],
      place: { pid: 83595, since: 314_634, tmux: null, launched: null, remote: null, background: "e5b81c24" },
    },
    ...(withMinimal
      ? [
          {
            // The second tool, started by CodeDeck in tmux, with a remote link: only its terminal is a
            // way in, it can be stopped but not restarted (its tool does not start)
            id: "f1a2b3c4-0000-4000-8000-00000000000f",
            role: null,
            harness: "minimal",
            doors: [],
            actions: [],
            noDoor: null,
            capabilities: MINIMAL,
            color: 5,
            short: "F",
            renamed: false,
            cwd: "",
            status: "idle" as const,
            started: Date.now() - 30 * 60_000,
            last: Date.now() - 2 * 60_000,
            prompt: "Rename the config keys",
            prompts: 1,
            title: "Config keys",
            model: null,
            context: null,
            message: null,
            step: null,
            turnDone: null,
            seen: false,
            continues: null,
            movedTo: null,
            report: null,
            turn: [],
            touched: [],
                  place: { pid: 91234, since: 1_100_000, tmux: { pane: "%7", session: "work" }, launched: "minimal-mock", remote: "https://example.org/session/f" },
            alive: true,
          },
        ]
      : []),
  ],
  identities: [
    { id: "e5b81c24-9d3a-4e7f-8c12-3a4b5c6d7e8f", color: 4, short: "E", title: "Initial project layout" },
    { id: "c41d7e02-5b9f-4a3c-8e21-9d0f1a2b3c4d", color: 2, short: "C", title: "Config defaults" },
    { id: "d92a0b13-7c4e-4d5f-9a6b-0e1f2a3b4c5d", color: 3, short: "D", title: "Initial project layout" },
    { id: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a", color: 1, short: "B", title: "Per-client rate limit for orders" },
    { id: "b07e11d4-6c3a-4f2e-8d90-1a2b3c4d5e6f", color: 0, short: "A", title: "Limiter documentation" },
  ],
  ruled: { session: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a", at: Date.now() - 20 * 60_000 },
  handovers: [],
  found: {
    outside: [
      {
        path: "/home/me/.claude/plans/api-docs-outline.md",
        session: "b07e11d4-6c3a-4f2e-8d90-1a2b3c4d5e6f",
        at: Date.now() - 42 * 60_000,
        fetched: null,
        size: 3100,
        modified: Date.now() - 42 * 60_000,
      },
      {
        path: "/tmp/limiter-bench.csv",
        session: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a",
        at: Date.now() - 3 * 3600_000,
        fetched: ".scratch/limiter-bench.csv",
        size: 14_200,
        modified: Date.now() - 3 * 3600_000,
      },
    ],
    pages: [
      {
        url: "https://claude.ai/artifact/7d1f3c2a-rate-limit-dashboard",
        title: "Rate limit dashboard mock-up",
        session: "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a",
        at: Date.now() - 95 * 60_000,
      },
    ],
  },
};
/** The titles the tool gave the mock sessions, to go back to */
const mockToolTitles = new Map(mockAssistant.sessions.map((s) => [s.id, s.title]));
// `?review`: the finished session is a reviewer, to see its findings; `?handovers` also a chain of
// handovers between the sessions
if (!live && (new URLSearchParams(location.search).has("review") || new URLSearchParams(location.search).has("handovers"))) {
  const done = mockAssistant.sessions.find((s) => s.status === "idle" && s.turnDone != null);
  if (done) done.role = "reviewer";
  if (done && new URLSearchParams(location.search).has("handovers")) {
    const coder = mockAssistant.sessions[0];
    const now = Date.now();
    const base = { role: "reviewer", result: null, returnedTo: null };
    mockAssistant.handovers = [
      { ...base, id: "2026-11-29-1810-rate-limit", at: now - 50 * 60_000, kind: "review", subject: coder.title ?? "Rate limit", purpose: "Mails schneller zuordnen", from: coder.id, to: done.id, file: ".scratch/handovers/2026-11-29-1810-rate-limit.md", stage: "answered", changed: now - 40 * 60_000 },
      { ...base, id: "2026-11-29-1700-docs", at: now - 3 * 3600_000, kind: "review", subject: "docs/", purpose: null, from: null, to: "gone", file: ".scratch/handovers/2026-11-29-1700-docs.md", result: ".scratch/handovers/2026-11-29-1700-docs-result.md", stage: "dropped", changed: now - 2 * 3600_000 },
      { ...base, role: null, id: "2026-11-29-1755-rate-limit-return", at: now - 30 * 60_000, kind: "return", subject: done.title ?? "Config defaults", purpose: "Mails schneller zuordnen", from: done.id, to: coder.id, file: ".scratch/handovers/2026-11-29-1755-rate-limit-return.md", stage: "pasting", changed: now - 30 * 60_000 },
    ];
  }
}

// `?relay`: the working session's account has used up 95 % of its five hours
if (!live && new URLSearchParams(location.search).has("relay")) {
  mockAssistant.sessions[0].account = "/home/me/.claude-private";
  mockAssistant.usage = mockAssistant.usage.map((u) => (u.account === "/home/me/.claude-private" ? { ...u, limits: [{ ...u.limits[0], used: 95 }, u.limits[1]] } : u));
}

// `?limit`: the accounts' limits are used up and cut the first session's turn off; `?limit=over`: they have started over since
const mockLimit = live ? null : new URLSearchParams(location.search).get("limit");
if (mockLimit !== null) {
  Object.assign(mockAssistant.sessions[0], { status: "idle", turnDone: Date.now() - 20 * 60_000, cutOff: true, seen: false, step: null });
  if (mockLimit !== "over") mockAssistant.usage = mockAssistant.usage.map((u) => ({ ...u, limits: u.limits.map((l, i) => (i === 0 ? { ...l, used: 100 } : l)) }));
}

// `?goeson`: the first session's turn is over, but the tests it left running wake it when they end
if (!live && new URLSearchParams(location.search).has("goeson")) {
  Object.assign(mockAssistant.sessions[0], { status: "idle", turnDone: Date.now() - 60_000, seen: false, step: null, goesOn: true, background: [{ id: "b1", kind: "shell", text: "cargo test --all" }] });
}

// `?nested`: a listed project in a subfolder, with a session that asks and an earlier one
const mockNested = !live && new URLSearchParams(window.location.search).has("nested");
if (mockNested) {
  const there = { cwd: "web", home: "web", foreign: true, touched: [], turn: [], turnDone: null, report: null };
  mockAssistant.sessions.push(
    { ...mockAssistant.sessions[0], ...there, id: "nested-asks", short: "X", title: "Web: asks something", status: "waiting", message: "May I run npm install?" },
    { ...mockAssistant.sessions[0], ...there, id: "nested-earlier", short: "Y", title: "Web: over since yesterday", status: "ended", last: Date.now() - 20 * 3600_000 },
  );
}
const mockAssistantListeners = new Set<(state: AssistantState) => void>();

export function assistantState(): Promise<AssistantState> {
  if (live) return invoke("assistant_state");
  return Promise.resolve(mockWithWays(mockAssistant));
}

/** The mock state with what the backend works out when it is asked: ways per session, whether ▶ starts. */
function mockWithWays(state: AssistantState): AssistantState {
  const p = mockPlatform();
  // With the second tool the project runs with it, and it cannot start sessions
  return { ...state, canStart: !!p.tmux && !withMinimal, sessions: state.sessions.map((s) => ({ ...s, ...mockWays(s, p), needs: mockNeeds(s) })) };
}

/** The mock's stand-in for `Session::needs` in bridge.rs. */
function mockNeeds(s: Session): "asks" | "done" | null {
  if (!s.capabilities.liveStatus) return null;
  if (s.status === "waiting") return "asks";
  if (s.status === "idle" && s.goesOn) return null;
  return s.turnDone != null && (s.status === "idle" || (s.status === "ended" && s.role === "reviewer" && !s.seen)) ? "done" : null;
}

export function onAssistantChanged(callback: (state: AssistantState) => void): () => void {
  if (live) {
    const unlisten = listen<AssistantState>("assistant_changed", (event) => callback(event.payload));
    return () => void unlisten.then((stop) => stop());
  }
  mockAssistantListeners.add(callback);
  return () => mockAssistantListeners.delete(callback);
}

/** The mock's stand-in for the backend telling the windows of a change. */
function mockChanged() {
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
}

/** Preview only: the working session asks for a permission, as if its tool said so. */
function mockAsk() {
  mockAssistant.sessions = mockAssistant.sessions.map((x) =>
    x.status === "working" ? { ...x, status: "waiting", message: "Claude needs your permission to use Bash", last: Date.now() } : x,
  );
  mockChanged();
}
if (!live) (window as unknown as { mockAsk: () => void }).mockAsk = mockAsk;

/** The rules a session starting now gets, word for word, and whether the rule for presentations (only with Shoqe installed) is among them. */
export interface StartRulesNow {
  text: string;
  shoqe: boolean;
}

/** The rules a session starting now gets (the mock copies the backend's; `?shoqe=none`: without Shoqe). */
export function startRules(): Promise<StartRulesNow> {
  if (live) return invoke("start_rules");
  const shoqe = new URLSearchParams(window.location.search).get("shoqe") !== "none";
  const base =
    "Rules from CodeDeck, the app the user watches this project with. They are always the same and the user sees them there:\n" +
    "- Put drafts, mock-ups, throwaway scripts and test data into .scratch/ in this project, not into /tmp or your home folder. Git ignores that folder; the user sees it in CodeDeck. Give each draft a folder of its own (.scratch/<name>/): the files the user should open sit at its top (index.html or the main document first, variants beside it), everything else goes into subfolders. When you go on with a draft, change it in its folder instead of making a new one; a new folder only for something new. Delete throwaway scripts and test data once you no longer need them; keep what the user should look at.\n" +
    "- A comment that starts with @ai in a file is an instruction from the user. Once you have done what it asks, delete the comment.\n" +
    "- When you publish a page somewhere else (a shared document, an artifact, a gist, a paste), say so in your answer and give its link.\n" +
    "- When you write a prompt for a later session, in this project or another one, save it as a Markdown file in .scratch/prompts/ of that project, named after what it asks for. The user finds it there in CodeDeck.";
  const presentations =
    "\n- When the user asks for a presentation (slides, a deck, a talk) and names no format, write it for Shoqe, the presentation viewer of Qiew: one Markdown file `<topic>.shoqe.md` in the syntax of Marp, slides separated by a line `---` with an empty line before it. Run `shoqe --format` once for the details.";
  return Promise.resolve({ text: shoqe ? base + presentations : base, shoqe });
}

/** The user's title and short name for a session; an empty title brings the tool's back, an empty short name keeps it. */
export function renameSession(id: string, title: string | null, short: string | null): Promise<void> {
  if (live) return invoke("rename_session", { id, title, short });
  const name = title?.trim() || null;
  mockAssistant.sessions = mockAssistant.sessions.map((s) =>
    s.id === id ? { ...s, title: name ?? mockToolTitles.get(id) ?? null, renamed: name !== null, short: short?.trim().slice(0, 4) || s.short } : s,
  );
  mockAssistant.identities = mockAssistant.sessions.map((s) => ({ id: s.id, color: s.color, short: s.short, title: s.title }));
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  return Promise.resolve();
}

/** What a session had by itself before the user chose its sign, in the preview. */
const mockGiven = new Map<string, { color: number; short: string }>();

/** The user's colour (index of the session colours) and short name for a session's sign; `reset` gives it
 *  back the ones it had by itself. */
export function restyleSession(id: string, color: number | null, short: string | null, reset = false): Promise<void> {
  if (live) return invoke("restyle_session", { id, color, short, reset });
  const restyle = <I extends { id: string; color: number; short: string }>(i: I): I => {
    if (i.id !== id) return i;
    if (reset) return { ...i, ...mockGiven.get(id) };
    const next = { ...i, color: color ?? i.color, short: short?.trim().slice(0, 4) || i.short };
    if (!mockGiven.has(id)) mockGiven.set(id, { color: i.color, short: i.short });
    return next;
  };
  mockAssistant.sessions = mockAssistant.sessions.map(restyle);
  mockAssistant.identities = mockAssistant.identities.map((i) => ({ ...restyle(i), styled: i.id === id ? !reset : i.styled }));
  if (reset) mockGiven.delete(id);
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  return Promise.resolve();
}

/** Takes a session off the list of this project; it comes back by itself when it takes its next step. */
export function forgetSession(id: string): Promise<void> {
  if (live) return invoke("forget_session", { id });
  mockAssistant.sessions = mockAssistant.sessions.filter((s) => s.id !== id);
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  return Promise.resolve();
}

/** What tidying up the list did: the sessions taken off and those that stayed. */
export type Tidied = { removed: string[]; kept: string[] };

/** Takes the given sessions off the list where they no longer run and no tmux pane of them is left;
 * what runs, or cannot be told, stays. Like `forgetSession`, one comes back when it reports again. */
export function tidySessions(ids: string[]): Promise<Tidied> {
  if (live) return invoke("tidy_sessions", { ids });
  // The preview has no tmux: over is what ended, whose process is gone, or what is known from its log only
  const over = (s: Session) => s.alive === false || ((s.status === "ended" || !s.capabilities.liveStatus) && s.alive !== true);
  const asked = mockAssistant.sessions.filter((s) => ids.includes(s.id));
  const removed = asked.filter(over).map((s) => s.id);
  const kept = ids.filter((id) => !removed.includes(id));
  if (removed.length > 0) {
    mockAssistant.sessions = mockAssistant.sessions.filter((s) => !removed.includes(s.id));
    mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  }
  return Promise.resolve({ removed, kept });
}

/** The user saw a session's finished turn: it waits no longer (until its next turn). */
export function sessionSeen(id: string): Promise<void> {
  if (live) return invoke("session_seen", { id });
  mockAssistant.sessions = mockAssistant.sessions.map((s) => (s.id === id && s.turnDone != null ? { ...s, seen: true } : s));
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  return Promise.resolve();
}

/** Continues this one conversation in tmux (not the latest, as `startSession` does): the tmux session's name. */
/** Goes on with a session at the other place: led from the deck or in its terminal. A running one is ended and
 *  continued there, an ended one continued there; the tmux session it runs in now. */
export function moveSession(project: string, session: string, deck: boolean): Promise<string> {
  if (live) return invoke("move_session", { project, session, deck });
  console.info("move session", session, deck ? "to the deck" : "to its terminal");
  return Promise.resolve(`codedeck-${project.split("/").pop()}`);
}

export function resumeSession(project: string, session: string): Promise<string> {
  if (live) return invoke("resume_session", { project, session });
  return Promise.resolve(`codedeck-${project.split("/").pop()}`);
}

/** Copies a file a session left outside into the scratch folder; the copy's project-relative path. */
export function fetchOutside(path: string): Promise<string> {
  if (live) return invoke("fetch_outside", { path });
  const name = path.split("/").pop() ?? "file";
  const copy = `.scratch/${name}`;
  mockAssistant.found = { ...mockAssistant.found, outside: mockAssistant.found.outside.map((f) => (f.path === path ? { ...f, fetched: copy } : f)) };
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  return Promise.resolve(copy);
}

/** Opens a file left outside in its program for viewing, or (`role` null) shows it in the file manager. */
export function openOutside(path: string, role: "view" | "edit" | null): Promise<void> {
  if (live) return invoke("open_outside", { path, role });
  console.info(role ? "would open" : "would show in the file manager", path);
  return Promise.resolve();
}

/** Forgets a file left outside (by its path) or a published page (by its address). */
export function forgetFound(key: string): Promise<void> {
  if (live) return invoke("forget_found", { key });
  mockAssistant.found = {
    outside: mockAssistant.found.outside.filter((f) => f.path !== key),
    pages: mockAssistant.found.pages.filter((p) => p.url !== key),
  };
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  return Promise.resolve();
}

/** Whether one account's coding tool reports to CodeDeck. */
export interface Connection {
  /** `id` of the tool */
  harness: string;
  /** The account's configuration directory */
  dir: string;
  /** The file the connection is written into */
  settings: string;
  installed: boolean;
  /** It reports to another CodeDeck than this one, e.g. a development build */
  other: string | null;
  /** What the tool runs to report, for this CodeDeck */
  command: string;
  /** CodeDeck hears the account's usage (see `usageFrom`) */
  usage: boolean;
  /** How the usage reaches CodeDeck: CodeDeck on the tool's status line, set up on its own, or with
   *  the hooks (connecting sets it up, and it is not taken off alone) */
  usageFrom: "statusLine" | "hooks" | "none";
  /** The status line of the user's that stays in use alongside; `null`: there is none */
  usageKeeps: string | null;
  /** What it would run as the status line, for this CodeDeck (the one that stays is `--then` in it) */
  usageCommand?: string;
  /** A tool that runs new hooks only once approved (`HarnessInfo.hookReview`): how many of
   *  CodeDeck's hooks are; `null` for one that needs no approval or is not connected */
  review: { approved: number; of: number } | null;
}

let mockConnections: Connection[] = [
  { harness: "claude", dir: "/home/me/.claude", settings: "/home/me/.claude/settings.json", installed: true, other: null, command: "/usr/bin/codedeck hook", usage: true, usageFrom: "statusLine", usageKeeps: "bash /home/me/.claude/statusline.sh", review: null },
  { harness: "claude", dir: "/home/me/.claude-private", settings: "/home/me/.claude-private/settings.json", installed: false, other: null, command: "/usr/bin/codedeck hook", usage: true, usageFrom: "statusLine", usageKeeps: null, review: null },
  { harness: "codex", dir: "/home/me/.codex", settings: "/home/me/.codex/hooks.json", installed: true, other: null, command: "/usr/bin/codedeck hook --harness codex", usage: true, usageFrom: "hooks", usageKeeps: null, review: { approved: 5, of: 8 } },
  { harness: "agy", dir: "/home/me/.gemini", settings: "/home/me/.gemini/config/hooks.json", installed: false, other: null, command: "/usr/bin/codedeck hook --harness agy", usage: false, usageFrom: "hooks", usageKeeps: null, review: null },
];

// `?usage=groups`: the Antigravity account has its own limits per group of models, the first session
// works with a Claude model whose group runs short while Gemini has room (`?usage=groups&relay` …)
if (!live && new URLSearchParams(location.search).get("usage") === "groups") {
  const sec = Math.floor(Date.now() / 1000);
  mockConnections = mockConnections.map((c) => (c.harness === "agy" ? { ...c, installed: true, usage: true } : c));
  mockAssistant.usage = [
    ...mockAssistant.usage,
    {
      account: "/home/me/.gemini",
      limits: [
        { minutes: 300, used: 49, resetsAt: sec + 3 * 3600 + 240, group: "gemini" },
        { minutes: 300, used: 93, resetsAt: sec + 3 * 3600 + 3240, group: "3p" },
        { minutes: 10080, used: 38, resetsAt: sec + 6 * 86400 + 11 * 3600, group: "gemini" },
        { minutes: 10080, used: 21, resetsAt: sec + 6 * 86400 + 19 * 3600, group: "3p" },
        { minutes: 43200, used: 0, resetsAt: 0, group: "3p" },
      ],
      groups: [
        { id: "gemini", name: "Gemini Models", models: ["Gemini Neon", "Gemini Carbon", "Gemini Helium", "Gemini Hydrogen", "Orchestrator (Neon)"] },
        { id: "3p", name: "Claude and GPT models", models: ["Claude Opus 5.5", "Claude Sonnet 5.5"] },
      ],
      seen: Date.now() - 30_000,
    },
  ];
  Object.assign(mockAssistant.sessions[0], { account: "/home/me/.gemini", model: "claude-opus-5-5" });
}

/** The connection of every tool and account found. */
export function harnessConnections(): Promise<Connection[]> {
  if (live) return invoke("harness_connections");
  return Promise.resolve(mockConnections);
}

/** Makes the tool of one account (`dir`) report to CodeDeck, or stops that. */
export function setHarnessConnection(harness: string, account: string, install: boolean): Promise<Connection[]> {
  if (live) return invoke("set_harness_connection", { harness, account, install });
  mockConnections = mockConnections.map((c) =>
    c.harness === harness && c.dir === account ? { ...c, installed: install, other: null, review: install && c.harness === "codex" ? { approved: 0, of: 8 } : null } : c,
  );
  // As the backend: the account shows connected too, in every window (here: this one)
  const changed = mockAccounts.find((a) => a.harness === harness && a.dir === account);
  if (changed) changed.connected = install;
  mockAccountListeners.forEach((l) => l());
  return Promise.resolve(mockConnections);
}

/** A handover as the dialog makes it (docs/ARBEITSMODI.md 3). */
export interface HandoverRequest {
  kind: string;
  role: string | null;
  readOnly: boolean;
  subject: string;
  /** The new session's title */
  title: string | null;
  purpose: string | null;
  from: string | null;
  /** Its first prompt, `{file}` standing for the request's file */
  prompt: string;
  /** The request's text, for the file */
  text: string;
  /** The file's name, without folder and `.md` */
  file: string;
  /** The new session runs as a report, without a window */
  report?: boolean;
  /** The new session is led from the deck (never a report) */
  deck?: boolean;
  /** Optional model override (`""`: tool's own default, omitted/null: account's default model) */
  model?: string | null;
}

let mockHandovers = 0;

/** Starts a session in `account` that takes the handover. The handover's id. */
export function startHandover(project: string, account: string, request: HandoverRequest): Promise<string> {
  if (live) return invoke("start_handover", { project, account, request });
  mockHandovers += 1;
  const now = Date.now();
  mockAssistant.handovers = [...mockAssistant.handovers, { id: request.file, at: now, kind: request.kind, role: request.role, subject: request.subject, purpose: request.purpose, from: request.from, to: `mock-taker-${mockHandovers}`, file: `.scratch/handovers/${request.file}.md`, result: null, stage: "given", returnedTo: null, changed: now, report: request.report }];
  mockChanged();
  return Promise.resolve(request.file);
}

/** Gives the handover to a session that runs already. What to paste there. */
export function giveHandover(project: string, session: string, request: HandoverRequest): Promise<string> {
  const path = `.scratch/handovers/${request.file}.md`;
  if (live) return invoke("give_handover", { project, session, request });
  const now = Date.now();
  mockAssistant.handovers = [...mockAssistant.handovers, { id: request.file, at: now, kind: request.kind, role: request.role, subject: request.subject, purpose: request.purpose, from: request.from, to: session, file: path, result: null, stage: "pasting", returnedTo: null, changed: now }];
  mockChanged();
  return Promise.resolve(request.prompt.replace("{file}", path));
}

/** The text of a handover's request, to paste it whole. */
export function handoverText(project: string, id: string): Promise<string> {
  if (live) return invoke("handover_text", { project, id });
  return Promise.resolve("# Review request\n\n(mock)");
}

/** Keeps a handover's result as the user edited it. Its project-relative path. */
export function keepHandoverResult(project: string, id: string, text: string): Promise<string> {
  if (live) return invoke("keep_handover_result", { project, id, text });
  const path = `.scratch/handovers/${id}-result.md`;
  mockAssistant.handovers = mockAssistant.handovers.map((h) => (h.id === id ? { ...h, result: path } : h));
  mockChanged();
  return Promise.resolve(path);
}

/** A handover moves on by the user's hand: gone on to `to`, or let go. */
export function handoverStage(project: string, id: string, stage: HandoverStage, to: string | null = null): Promise<void> {
  if (live) return invoke("handover_stage", { project, id, stage, to });
  mockAssistant.handovers = mockAssistant.handovers.map((h) => (h.id === id ? { ...h, stage, returnedTo: to ?? h.returnedTo, changed: Date.now() } : h));
  mockChanged();
  return Promise.resolve();
}

/** What a session said at the end of its latest turn, in full; `null` when its log is not known. */
export function sessionReport(project: string, session: string): Promise<string | null> {
  if (live) return invoke("session_report", { project, session });
  return Promise.resolve(
    "## Geprüft\n\nDen Diff der Runde, config.rs mit seinen Aufrufern und die Tests der Konfiguration.\n\n## Befunde\n\n[must] src/config.rs:42 – Ein leerer Wert in der Umgebung überschreibt den alten Standard statt auf ihn zurückzufallen.\n[should] tests/config.rs:18 – Der Test prüft nur den Fall mit gesetzter Variable.\n[could] Die README nennt die neuen Variablen nicht.\n\n## Urteil\n\nFast fertig: erst den leeren Wert abfangen.",
  );
}

/** A conversation led from CodeDeck as the backend knows it (docs/GESPRAECH.md). */
export interface TalkHeard {
  /** Everything told and kept, in its order */
  told: Told[];
  /** A holder runs: the session can be talked to */
  open: boolean;
  /** The tool that is led; empty without a holder */
  harness: string;
  /** Its holder takes a message into a running turn (one of an older CodeDeck does not) */
  interject?: boolean;
}

/** One more message of a conversation; `n` is its place, `null` for a piece of streamed text. */
export interface TalkTold {
  session: string;
  n: number | null;
  told: Told;
}

// The preview's conversations: one per session, started with a sample and answered by a script
const mockTalks = new Map<string, Told[]>();
const mockTalkListeners = new Set<(told: TalkTold) => void>();
const mockTalkOf = (session: string) => {
  if (!mockTalks.has(session))
    mockTalks.set(session, [...mockTalkSample(session), ...(mockLimit !== null ? [{ kind: "turn_done" as const, ok: false, stopped: false, error: "You've hit your 5-hour limit", at: Date.now() - 20 * 60_000 }] : [])]);
  return mockTalks.get(session) as Told[];
};
function mockTell(session: string, told: Told) {
  const kept = told.kind !== "piece";
  if (kept) mockTalkOf(session).push(told);
  mockTalkListeners.forEach((l) => l({ session, n: kept ? mockTalkOf(session).length - 1 : null, told }));
  if (told.kind === "asked") mockBusy.add(session);
  // As the holder does: the next prompt waiting goes once the turn ends
  if (told.kind === "turn_done") {
    mockBusy.delete(session);
    const next = mockQueue.get(session)?.shift();
    if (next) {
      mockTell(session, { kind: "unqueued", id: next.id });
      mockAnswer(session, next.text);
    }
  }
}
/** The made-up sessions working on a turn, and the prompts that wait for it to end */
const mockBusy = new Set<string>();
const mockQueue = new Map<string, { id: string; text: string }[]>();
/** The made-up session answers a prompt: it writes a file, asks once when the prompt says "ask", and ends. */
function mockAnswer(session: string, text: string) {
  const say = (after: number, told: Told) => setTimeout(() => mockTell(session, told), after);
  mockTell(session, { kind: "asked", text, images: 0, at: Date.now() });
  say(300, { kind: "step", id: `m${Date.now()}`, parent: null, what: "read", title: "config.rs", file: "src/config.rs", detail: null });
  // "draft": it lays out a draft to look at, as the workbench's example (T123)
  if (/\bdraft\b|entwurf/i.test(text)) {
    say(500, { kind: "step", id: "mock-draft", parent: null, what: "write", title: "index.html", file: ".scratch/werkbank/index.html", detail: null });
    say(550, { kind: "step_done", id: "mock-draft", output: null, failed: false });
    say(600, { kind: "step", id: "mock-preview", parent: null, what: "write", title: "preview.png", file: ".scratch/werkbank/assets/preview.png", detail: null });
    say(650, { kind: "step_done", id: "mock-preview", output: null, failed: false });
  }
  if (/\bask\b|frag/i.test(text)) {
    say(700, { kind: "step", id: "mock-step", parent: null, what: "command", title: "cargo test config", file: null, detail: "Runs the tests of the configuration" });
    say(800, { kind: "request", id: "mock-request", step: "mock-step", at: Date.now() + 800, ask: { about: "permission", title: "Bash", text: "cargo test config", file: null, reason: "Runs the tests of the configuration", offers: [{ id: "0", what: "rule", text: "Bash(cargo test:*)" }] } });
    return;
  }
  const words = `Done: ${text.slice(0, 60)}. The change is in src/config.rs.`.split(" ");
  words.forEach((word, i) => say(700 + i * 60, { kind: "piece", text: (i ? " " : "") + word, parent: null }));
  say(700 + words.length * 60, { kind: "text", text: words.join(" "), parent: null });
  say(4000 + words.length * 60, { kind: "turn_done", ok: true, stopped: false, error: null, at: Date.now() + 4000 + words.length * 60 });
}
const mockDeck = live ? null : new URLSearchParams(window.location.search).get("deck");
/** `?deck=long`: the same session with a long conversation, for measuring (`tools/perf.py`) */
const mockDeckAsk = mockDeck === "ask" || mockDeck === "long";
const MOCK_DECK_ASKS = "b07e11d4-6c3a-4f2e-8d90-1a2b3c4d5e6f";

/** An answer about as long as a real one, with a list, a table and code. */
const MOCK_LONG_ANSWER = Array.from(
  { length: 6 },
  (_, i) =>
    `## Part ${i + 1}\n\nThe limiter in \`src/limit/part${i}.rs\` reads **its settings** once at the start and keeps them, so that a request costs no look into the environment; see \`config.rs:${i + 12}\`.\n\n- the first case is covered by a test\n- the second one is *not*, it needs a clock\n\n| Variable | Default |\n|:---|---:|\n| \`LIMIT_${i}\` | ${i * 10} |\n\n\`\`\`\nlet limit = Limit::from_env(${i})?;\n\`\`\`\n`,
).join("\n");

function mockLongTalk(turns: number): Told[] {
  const told: Told[] = [];
  for (let turn = 0; turn < turns; turn++) {
    const at = Date.now() - (turns - turn) * 10 * 60_000;
    told.push({ kind: "asked", text: `Go on with step ${turn + 1} of the plan`, images: 0, at });
    for (let i = 0; i < 40; i++) {
      const id = `l${turn}-${i}`;
      told.push({ kind: "step", id, parent: null, what: i % 4 === 0 ? "write" : i % 4 === 1 ? "command" : "read", title: `file${i}.rs`, file: i % 4 === 1 ? null : `/home/me/projects/acme/acme-orbit-api/src/part${turn}/file${i}.rs`, detail: null });
      told.push({ kind: "step_done", id, output: "ok", failed: false });
    }
    told.push({ kind: "text", text: MOCK_LONG_ANSWER, parent: null });
    told.push({ kind: "turn_done", ok: true, stopped: false, error: null, at: at + 5 * 60_000 });
  }
  return told;
}

/** Preview only: streams an answer into the long conversation; the time each piece held the window at once (ms).
 *  What is drawn later (gathered pieces) shows only in the CPU time `tools/perf.py` measures. */
async function mockStream(pieces = 200, every = 30): Promise<{ mean: number; p95: number; max: number }> {
  const took: number[] = [];
  mockTell(MOCK_DECK_ASKS, { kind: "asked", text: "Sum it up", images: 0, at: Date.now() });
  const size = Math.ceil(MOCK_LONG_ANSWER.length / pieces);
  for (let i = 0; i < pieces; i++) {
    const began = performance.now();
    mockTell(MOCK_DECK_ASKS, { kind: "piece", text: MOCK_LONG_ANSWER.slice(i * size, (i + 1) * size), parent: null });
    // What React draws at once, and the layout it asked for; not the wait for the next frame
    await Promise.resolve();
    document.body.getBoundingClientRect();
    took.push(performance.now() - began);
    await new Promise((r) => setTimeout(r, every));
  }
  mockTell(MOCK_DECK_ASKS, { kind: "text", text: MOCK_LONG_ANSWER, parent: null });
  mockTell(MOCK_DECK_ASKS, { kind: "turn_done", ok: true, stopped: false, error: null, at: Date.now() });
  took.sort((a, b) => a - b);
  const round = (n: number) => Math.round(n * 10) / 10;
  return { mean: round(took.reduce((a, b) => a + b, 0) / took.length), p95: round(took[Math.floor(took.length * 0.95)]), max: round(took[took.length - 1]) };
}
if (mockDeck === "long") (window as unknown as { mockStream: typeof mockStream }).mockStream = mockStream;

function mockTalkSample(session?: string): Told[] {
  if (mockDeck === "long" && session === MOCK_DECK_ASKS) return mockLongTalk(30);
  if (mockDeckAsk && session === MOCK_DECK_ASKS)
    return [
      { kind: "asked", text: "Which settings does the limiter read?", images: 0, at: Date.now() - 9 * 60_000 },
      { kind: "text", text: "Three, all from the environment:\n\n| Variable | Default | Meaning |\n|:---------|--------:|---------|\n| `LIMIT_RPS` | 20 | requests per second and client |\n| `LIMIT_BURST` | 40 | what may come at once |\n| `LIMIT_OFF` | *unset* | switches it off for tests |\n\nThe start is at `config.rs:12`, notes on the ports lie in `~/notes/ports.md`, compared with `origin/main`; see also `rate_limit.rs`.\n\n> The names follow [the twelve-factor app](https://12factor.net/config); see also https://example.com/limits.", parent: null },
      { kind: "turn_done", ok: true, stopped: false, error: null, at: Date.now() - 8 * 60_000 },
      { kind: "asked", text: "Document the limiter", images: 0, at: Date.now() - 4 * 60_000 },
      { kind: "step", id: "doc-step", parent: null, what: "command", title: "cargo test --all -- --nocapture", file: null, detail: "Runs all tests to quote their output" },
      { kind: "request", id: "doc-ask", step: "doc-step", at: Date.now() - 3 * 60_000, ask: { about: "permission", title: "Bash", text: "cargo test --all -- --nocapture", file: null, reason: "Runs all tests to quote their output", offers: [] } },
    ];
  return [
    { kind: "facts", models: [{ id: "default", label: "Opus 5.5", more: false, standard: true }, { id: "haiku", label: "Haiku 5.5", more: false }], modes: [{ id: "plan", label: "plan", more: false, kind: "plan" }, { id: "default", label: "default", more: false, kind: "ask" }, { id: "acceptEdits", label: "acceptEdits", more: false, kind: "edits_free" }, { id: "auto", label: "auto", more: false, kind: "auto" }], model: null, mode: "default", commands: [{ name: "compact", about: "Clear conversation history but keep a summary in context" }, { name: "context", about: "Show current context usage" }, { name: "cost", about: "Show the total cost and duration of the current session" }, { name: "review", about: "Review a pull request", hint: "<pr>" }, { name: "init", about: "Initialize a new CLAUDE.md file with codebase documentation" }] },
    { kind: "asked", text: "Make the config read its defaults from the environment, keep the old values as fallback.", images: 0, at: Date.now() - 22 * 60_000 },
    { kind: "state", model: "default", mode: null },
    { kind: "step", id: "t1", parent: null, what: "read", title: "config.rs", file: "src/config.rs", detail: null },
    { kind: "step_done", id: "t1", output: "pub struct Config {", failed: false },
    { kind: "text", text: "I read the configuration first.", parent: null },
    { kind: "step", id: "t2", parent: null, what: "write", title: "config.rs", file: "src/config.rs", detail: null },
    { kind: "step_done", id: "t2", output: "The file src/config.rs has been updated.", failed: false },
    { kind: "step", id: "t3", parent: null, what: "command", title: "cargo test config", file: null, detail: "Runs the tests of the configuration" },
    { kind: "step_done", id: "t3", output: "test result: ok. 4 passed", failed: false },
    { kind: "text", text: "The defaults now come from the environment: `src/config.rs` reads `APP_PORT` and `APP_HOST` and falls back to the old values.\n\n| Variable | Default | Read in |\n|:---------|--------:|---------|\n| `APP_PORT` | 8080 | `src/config.rs` |\n| `APP_HOST` | 127.0.0.1 | `src/config.rs` |\n\n> Not done yet: the README does not name the new variables (see [the twelve-factor app](https://12factor.net/config)).", parent: null },
    { kind: "turn_done", ok: true, stopped: false, error: null, at: Date.now() - 19 * 60_000 },
  ];
}

/** The conversation of a session that is, or was, led from CodeDeck: everything told so far. */
export function talkHeard(session: string): Promise<TalkHeard> {
  if (live) return invoke("talk_heard", { session });
  return Promise.resolve({ told: [...mockTalkOf(session)], open: true, harness: "claude", interject: true });
}

function mockGoesOn(session: string, now: Partial<Session>) {
  mockAssistant.sessions = mockAssistant.sessions.map((s) => (s.id === session ? { ...s, ...now, last: Date.now() } : s));
  mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  mockOverviewListeners.forEach((l) => l());
}

/** Says something to a session led from CodeDeck: a prompt, the answer to what it asked, stop. */
export function talkSay(session: string, said: Said): Promise<void> {
  if (live) return invoke("talk_say", { session, said });
  if (said.kind === "interject" && mockBusy.has(session)) mockTell(session, { kind: "interjected", text: said.text, images: said.images?.length ?? 0, at: Date.now() });
  else if (said.kind === "interject") mockAnswer(session, said.text);
  if (said.kind === "prompt" && mockBusy.has(session)) {
    const queued = { id: `q${Date.now()}`, text: said.text };
    mockQueue.set(session, [...(mockQueue.get(session) ?? []), queued]);
    mockTell(session, { kind: "queued", ...queued });
  } else if (said.kind === "prompt") mockAnswer(session, said.text);
  if (said.kind === "unqueue") {
    mockQueue.set(session, (mockQueue.get(session) ?? []).filter((q) => q.id !== said.id));
    mockTell(session, { kind: "unqueued", id: said.id, back: !said.discard });
  }
  if (said.kind === "stop") mockTell(session, { kind: "turn_done", ok: true, stopped: true, error: null });
  if (said.kind === "answer") {
    mockTell(session, { kind: "settled", id: said.request });
    // As the hooks would tell: it works on for a moment, then its turn is done
    mockGoesOn(session, { status: "working", step: "cargo test --all", message: null });
    setTimeout(() => mockGoesOn(session, { status: "idle", step: null, turnDone: Date.now(), seen: false }), 4000);
    mockTell(session, { kind: "step_done", id: "mock-step", output: said.reply.is === "deny" ? "Denied" : "test result: ok. 4 passed", failed: said.reply.is === "deny" });
    mockTell(session, { kind: "text", text: said.reply.is === "deny" ? "I did not run the tests." : "The tests pass.", parent: null });
    mockTell(session, { kind: "turn_done", ok: true, stopped: false, error: null });
  }
  return Promise.resolve();
}

/** How big the kept conversation of a session is, in bytes; `null` when none is kept. */
export function talkLogSize(session: string): Promise<number | null> {
  if (live) return invoke("talk_log_size", { session });
  return Promise.resolve(mockTalkOf(session).length ? 48_000 + mockTalkOf(session).length * 900 : null);
}

/** Deletes the kept conversation of a session no longer held ("Clean up…"). */
export function talkForget(session: string): Promise<void> {
  if (live) return invoke("talk_forget", { session });
  mockTalks.delete(session);
  return Promise.resolve();
}

/** Hears what the sessions of this window's project tell from now on. */
export function onTalkTold(handler: (told: TalkTold) => void): () => void {
  if (live) {
    const off = getCurrentWebviewWindow().listen<TalkTold>("talk_told", (e) => handler(e.payload));
    return () => void off.then((f) => f());
  }
  mockTalkListeners.add(handler);
  return () => void mockTalkListeners.delete(handler);
}

/** Hears when a session of this window's project is held from now on, or no longer. */
export function onTalkChanged(handler: (change: { session: string; open: boolean }) => void): () => void {
  if (!live) return () => {};
  const off = getCurrentWebviewWindow().listen<{ session: string; open: boolean }>("talk_changed", (e) => handler(e.payload));
  return () => void off.then((f) => f());
}

/** What a session was asked since `since` (Unix ms), word for word from its log, oldest first. */
export function sessionPrompts(project: string, session: string, since: number): Promise<string[]> {
  if (live) return invoke("session_prompts", { project, session, since });
  return Promise.resolve(["Make the config read its defaults from the environment, keep the old values as fallback.", "Update the README and the config tests too."]);
}

/** Opens the tool of one account in a new terminal, to approve CodeDeck's hooks there. */
export function reviewHooks(harness: string, account: string): Promise<void> {
  if (live) return invoke("review_hooks", { harness, account });
  // As if approved a moment later: the dialog sees it come
  setTimeout(() => {
    mockConnections = mockConnections.map((c) => (c.harness === harness && c.dir === account && c.review ? { ...c, review: { ...c.review, approved: c.review.of } } : c));
  }, 1500);
  return Promise.resolve();
}

/** Puts CodeDeck on the status line of one account (`dir`) to hear its usage, or takes it off. */
export function setUsageConnection(harness: string, account: string, install: boolean): Promise<Connection[]> {
  if (live) return invoke("set_usage_connection", { harness, account, install });
  mockConnections = mockConnections.map((c) => (c.harness === harness && c.dir === account ? { ...c, usage: install } : c));
  return Promise.resolve(mockConnections);
}

/** What changed from one commit (or snapshot) to another: the older one first. */
export function gitCompare(repo: string, from: string, to: string, project?: string): Promise<Patch> {
  if (live) return invoke("git_compare", { repo, from, to, project: project ?? null });
  return Promise.resolve(mockPatch(MOCK_PATCH, MOCK_MOVES));
}

/** Whether Dirq, the diff viewer of be spex, is installed. */
export function hasDiffViewer(): Promise<boolean> {
  if (live) return invoke("has_diff_viewer");
  // The preview has Dirq, unless ?platform=nodirq: then diffs show in CodeDeck itself
  return Promise.resolve(!(new URLSearchParams(window.location.search).get("platform") ?? "").split(",").includes("nodirq"));
}

/**
 * Shows a patch in Dirq (one window, reused). `id` names what it is: the same id is a new version of
 * it. `line`: the line of the patch to show; `file`: one file to show alone; `annotate`: lines may be commented (only for a patch of
 * the working tree), the comments come back as line comments; `repo`: the repository
 * (project-relative) Dirq may read for more lines around a change.
 */
export function showPatch(text: string, id?: string, how: { line?: number; file?: string; annotate?: boolean; repo?: string } = {}): Promise<void> {
  if (live) return invoke("show_patch", { text, id: id ?? null, line: how.line ?? null, file: how.file ?? null, annotate: how.annotate ?? false, repo: how.repo ?? null });
  console.info("would show in dirq", text.length, "bytes", how);
  return Promise.resolve();
}

/** A comment on a line written in Dirq: to add (or replace, same id), or `add` null to remove it. */
export interface DirqComment {
  id: string;
  add: { path: string; line: number; code: string; text: string; session: string | null } | null;
}

/** Comments written in Dirq for this window's project. */
export function onDirqComment(callback: (comment: DirqComment) => void): () => void {
  if (!live) return () => {};
  const unlisten = listen<DirqComment>("dirq_comment", (event) => callback(event.payload));
  return () => void unlisten.then((stop) => stop());
}

/** A comment from Marq on a block of an answer shown live there; `add` null: it was removed. */
export interface MarqComment {
  id: string;
  /** `<session>:<turn>`, as the window named it */
  doc: string;
  add: { line: number; quote: string; text: string } | null;
}

export function onMarqComment(callback: (comment: MarqComment) => void): () => void {
  if (!live) {
    // `?marq=note`: a comment on the first answer of the deck session of `?deck=ask`, as Marq would send it
    if (!new URLSearchParams(location.search).has("marq")) return () => {};
    const timer = setTimeout(() => callback({ id: "mocknote1", doc: `${MOCK_DECK_ASKS}:0`, add: { line: 3, quote: "Not done yet: the README does not name the new variables.", text: "Do that now, with an example for each." } }), 800);
    return () => clearTimeout(timer);
  }
  const unlisten = listen<MarqComment>("marq_comment", (event) => callback(event.payload));
  return () => void unlisten.then((stop) => stop());
}

/** Whether comments on an answer shown live in Marq come back to CodeDeck (`marq --help` names CODEDECK_SOCKET). */
export function marqCommentsCan(): Promise<boolean> {
  if (live) return invoke("marq_comments_can");
  return Promise.resolve(true);
}

/** Whether Marq, the Markdown viewer of be spex, is installed. */
export function hasMarkdownViewer(): Promise<boolean> {
  if (live) return invoke("has_markdown_viewer");
  return Promise.resolve(true);
}

/** Shows Markdown text as a page in Marq (one window, reused). */
/** Whether Marq can show text live from its standard input (`marq --help` names `--stdin`; once per start). */
export function marqLiveCan(): Promise<boolean> {
  if (live) return invoke("marq_live_can");
  return Promise.resolve(true);
}

/** Shows text in the live Marq window of `key` (with `start`, opens one); whether that window is open afterwards. */
export function marqLive(key: string, title: string, text: string, start: boolean): Promise<boolean> {
  if (live) return invoke("marq_live", { key, title, text, start });
  console.info("would show live in marq", key, title, text.length, "characters", start ? "(start)" : "");
  return Promise.resolve(start || mockMarqOpen.has(key)).then((open) => (open && mockMarqOpen.add(key), open));
}
const mockMarqOpen = new Set<string>();

/** Whether the live Marq window of `key` is still open (closed by the user, it is not). */
export function marqLiveOpen(key: string): Promise<boolean> {
  if (live) return invoke("marq_live_open", { key });
  return Promise.resolve(mockMarqOpen.has(key));
}

export function showMarkdown(text: string): Promise<void> {
  if (live) return invoke("show_markdown", { text });
  console.info("would show in marq", text.length, "characters");
  return Promise.resolve();
}

/** The git commands run so far, oldest first. */
export function gitLog(): Promise<GitRun[]> {
  if (live) return invoke("git_log");
  return Promise.resolve([]);
}

/** Calls back after every git command. */
export function onGitRan(callback: (run: GitRun) => void): () => void {
  if (live) {
    const unlisten = listen<GitRun>("git_ran", (event) => callback(event.payload));
    return () => void unlisten.then((stop) => stop());
  }
  mockListeners.add(callback);
  return () => mockListeners.delete(callback);
}

/** Calls back after changes inside a `.git` directory. */
export function onGitChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("git_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

const mockListeners = new Set<(run: GitRun) => void>();
let mockId = 0;
function mockRun(command: string, repos: string[], output = "", ok = true) {
  const at = Date.now();
  const changes = /^git (add|commit|pull|push|fetch|restore|rm|clean)\b/.test(command);
  repos.forEach((repo) =>
    mockListeners.forEach((cb) =>
      cb({ id: ++mockId, repo, command, ok, code: ok ? 0 : 1, ms: 9, at, changes, output }),
    ),
  );
}

function toEntry(node: FileNode): Entry {
  return {
    name: node.name,
    path: node.path,
    isDir: !!node.children,
    size: (node.tokens ?? 0) * 4,
  };
}

function find(nodes: FileNode[], path: string): FileNode | undefined {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children && path.startsWith(`${node.path}/`)) return find(node.children, path);
  }
}

function leaves(node: FileNode | undefined): FileNode[] {
  if (!node) return [];
  return node.children ? node.children.flatMap(leaves) : [node];
}

function mockCommits(repo: string): Commit[] {
  const now = Math.floor(Date.now() / 1000);
  const rows: [number, string, string | null, boolean][] =
    repo === ""
      ? [
          [4 * 60, "Add rate limit middleware", "Claude", true],
          [11 * 60, "Wire limiter into orders route", "Claude", false],
          [38 * 60, "Tighten config defaults", null, false],
          [26 * 3600, "Extract order validation", "Claude", false],
          [28 * 3600, "Bump axum to 0.8", null, false],
          [3 * 86400, "Initial project layout", null, false],
        ]
      : repo === "docs"
        ? [
            [20 * 60, "Document the limiter", "Claude", true],
            [27 * 3600, "Publish API reference", null, false],
          ]
        : [[5 * 86400, "Sample orders for tests", null, false]];
  return rows.map(([ago, subject, assistant, unpushed], i) => {
    const hash = `${repo || "root"}${i}`.padEnd(40, "0");
    return {
      hash,
      short: hash.slice(0, 7),
      at: now - ago,
      author: i === 2 ? "Kim Weber" : "You",
      byYou: i !== 2,
      subject,
      body: i === 0 ? "Token bucket per client, configured in limits.toml." : "",
      message: `${subject}${i === 0 ? "\n\nToken bucket per client, configured in limits.toml." : ""}${assistant ? "\n\nCo-authored-by: Claude <noreply@anthropic.com>" : ""}`,
      local: unpushed,
      assistant,
      files: 2 + i,
      insertions: 40 - i * 5,
      deletions: i * 3,
      unpushed,
      merge: false,
      root: i === rows.length - 1,
    };
  });
}

/** What the backend reports, derived from a patch, plus changes without a diff of their own. */
function mockPatch(text: string, extra: Change[] = []): Patch {
  const changes: Change[] = parsePatch(text).map((f) => ({
    path: f.path,
    from: f.from ?? null,
    status: f.status,
    similarity: f.status === "R" ? 100 : null,
    oldMode: f.status === "A" ? "000000" : "100644",
    newMode: f.status === "D" ? "000000" : "100644",
    added: f.binary ? null : f.added,
    removed: f.binary ? null : f.removed,
  }));
  const all = [...changes, ...extra];
  return {
    text,
    truncated: false,
    changes: all,
    newDirs: all.some((c) => c.path.startsWith("src/middleware/")) ? ["src/middleware", "src/http"] : [],
    goneDirs: extra.length ? ["src/net", "docs/old"] : [],
  };
}

const move = (from: string, path: string, similarity = 100, added = 0, removed = 0): Change => ({
  path, from, status: "R", similarity, oldMode: "100644", newMode: "100644", added, removed,
});

const MOCK_MOVES: Change[] = [
  move("src/net/client.rs", "src/http/client.rs"),
  move("src/net/retry.rs", "src/http/retry.rs", 92, 4, 2),
  move("src/util.rs", "src/helpers.rs"),
  { path: "docs/old/setup.md", from: null, status: "D", similarity: null, oldMode: "100644", newMode: "000000", added: 0, removed: 41 },
  { path: "scripts/release.sh", from: null, status: "M", similarity: null, oldMode: "100644", newMode: "100755", added: 0, removed: 0 },
  { path: "assets/logo.png", from: null, status: "A", similarity: null, oldMode: "000000", newMode: "100644", added: null, removed: null },
];

const MOCK_PATCH = `diff --git a/src/routes/orders.rs b/src/routes/orders.rs
index 1a2b3c4..5d6e7f8 100644
--- a/src/routes/orders.rs
+++ b/src/routes/orders.rs
@@ -12,7 +12,10 @@ use crate::limits::Limiter;
 pub async fn create_order(
     State(app): State<App>,
     Json(order): Json<NewOrder>,
-) -> Result<Json<Order>, ApiError> {
+) -> Result<Json<Order>, ApiError> {
+    app.limiter.check(&order.client)?;
+    dbg!(&order.client);
+
     let order = app.orders.insert(order).await?;
     Ok(Json(order))
 }
diff --git a/src/middleware/rate_limit.rs b/src/middleware/rate_limit.rs
new file mode 100644
--- /dev/null
+++ b/src/middleware/rate_limit.rs
@@ -0,0 +1,7 @@
+//! Token bucket per client.
+// TODO: refill on a timer instead of per request
+pub struct Limiter {
+    capacity: u32,
+    refill_per_sec: u32,
+}
+
diff --git a/src/config.rs b/src/config.rs
index 2b3c4d5..6e7f8a9 100644
--- a/src/config.rs
+++ b/src/config.rs
@@ -3,4 +3,4 @@
 pub struct Config {
-    pub timeout_secs: u64 = 30,
+    pub timeout_secs: u64 = 10,
     pub port: u16,
 }
diff --git a/tests/rate_limit.rs b/tests/rate_limit.rs
new file mode 100644
--- /dev/null
+++ b/tests/rate_limit.rs
@@ -0,0 +1,4 @@
+#[test]
+#[ignore]
+fn refuses_the_eleventh_request() {}
+
diff --git a/Cargo.toml b/Cargo.toml
index 3c4d5e6..7f8a9b0 100644
--- a/Cargo.toml
+++ b/Cargo.toml
@@ -8,3 +8,4 @@ edition = "2021"
 axum = "0.8"
 tokio = { version = "1", features = ["full"] }
+governor = "0.6"
`;

const MOCK_DOCS_PATCH = `diff --git a/api.md b/api.md
index 1111111..2222222 100644
--- a/api.md
+++ b/api.md
@@ -1,7 +1,7 @@
 # API
+
+Requests beyond 10 per second get \`429 Too Many Requests\`.
 
 ## Orders
-Orders are kept for 14 days.
+Orders are kept for 30 days.
-
-## Errors
 
`;

/* ── Attention ───────────────────────────────────────────────────────────── */

/** What the user wants to be told about, and how (kept for the machine, shared by all windows). */
export interface AttentionSettings {
  asks: boolean;
  done: boolean;
  gitFailed: boolean;
  taskbar: boolean;
  desktop: boolean;
  /** "Do not disturb" until then (Unix milliseconds); the window title still counts */
  quietUntil: number | null;
}

let mockAttention: AttentionSettings = { asks: true, done: true, gitFailed: false, taskbar: true, desktop: true, quietUntil: null };

export function attentionSettings(): Promise<AttentionSettings> {
  if (live) return invoke("attention_settings");
  return Promise.resolve({ ...mockAttention });
}

export function setAttentionSettings(settings: AttentionSettings): Promise<void> {
  if (live) return invoke("set_attention_settings", { settings });
  mockAttention = { ...settings };
  return Promise.resolve();
}

/** Tells the user, in the ways they chose; the preview only keeps what it would have said. A new one with the same `key` replaces the old one on the desktop. */
export function notifyAttention(key: string, summary: string, body: string): Promise<void> {
  if (live) return invoke("notify_attention", { key, summary, body });
  mockNotifications.push({ summary, body });
  return Promise.resolve();
}
const mockNotifications: { summary: string; body: string }[] = [];
if (!live) (window as unknown as { mockNotifications: typeof mockNotifications }).mockNotifications = mockNotifications;

/** What follows the project's name in the window title, e.g. "● 2 asking"; empty for nothing. */
export function setTitleStatus(status: string, asks = 0, done = 0): Promise<void> {
  if (live) return invoke("set_title_status", { status, asks, done });
  document.title = status ? `orbit-api ${status} – CodeDeck` : "orbit-api – CodeDeck";
  return Promise.resolve();
}

/* ── The app itself ──────────────────────────────────────────────────────── */

export interface AppInfo {
  version: string;
  /** Short hash of the commit it was built from; empty when built outside a repository */
  commit: string;
  /** The distribution, e.g. "Linux Mint 22.1" */
  os: string;
}

export function appInfo(): Promise<AppInfo> {
  if (live) return invoke("app_info");
  return Promise.resolve({ version: "0.1.1", commit: "fdffba4", os: "Linux Mint 22.1 (preview)" });
}

/** What this computer offers CodeDeck, found once when it starts (`platform.rs`). */
export interface Platform {
  /** tmux version, e.g. "tmux 3.4"; null: sessions cannot be started or continued from CodeDeck */
  tmux: string | null;
  /** The terminal program's name; null: no terminal door */
  terminal: string | null;
  /** A session started by hand in a terminal can have its window brought to the front (X11) */
  raiseWindows: boolean;
  globalShortcuts: boolean;
  placeWindows: boolean;
  wayland: boolean;
  /** `$XDG_CURRENT_DESKTOP`, e.g. "X-Cinnamon" */
  desktop: string;
  /** A tray host runs */
  tray: boolean;
  /** What a desktop binds to a key to bring CodeDeck to the front: this program with `--toggle` */
  toggleCommand: string;
}

/** One thing CodeDeck looked for on this computer, for the welcome (`welcome.rs`). */
export interface Check {
  id: string;
  kind: "tool" | "git" | "tmux" | "terminal" | "windows" | "tray" | "clipboard" | "viewer";
  name: string;
  url: string | null;
  status: "found" | "missing" | "limited";
  /** What was found: a version, a program, the window system */
  detail: string | null;
  urgency: "essential" | "helpful" | "niceToHave";
  /** The command that installs it, where known */
  install: string | null;
}

/** What CodeDeck looked for; `fresh` looks again first and tells every window. */
export function checkup(fresh: boolean): Promise<Check[]> {
  if (live) return invoke("checkup", { fresh });
  const p = mockPlatform();
  const off = (new URLSearchParams(window.location.search).get("platform") ?? "").split(",");
  const viewer = (name: string, program: string, here: boolean): Check => ({ id: program, kind: "viewer", name, url: `https://bespex.github.io/${program}/`, status: here ? "found" : "missing", detail: null, urgency: program === "marq" || program === "dirq" ? "helpful" : "niceToHave", install: null });
  return Promise.resolve([
    { id: "tool:claude", kind: "tool", name: "Claude Code", url: "https://claude.com/product/claude-code", status: off.includes("notool") ? "missing" : "found", detail: null, urgency: "essential", install: null },
    { id: "git", kind: "git", name: "git", url: "https://git-scm.com", status: "found", detail: "2.43.0", urgency: "essential", install: null },
    { id: "tmux", kind: "tmux", name: "tmux", url: "https://github.com/tmux/tmux/wiki", status: p.tmux ? "found" : "missing", detail: p.tmux?.replace("tmux ", "") ?? null, urgency: "essential", install: p.tmux ? null : "sudo apt install tmux" },
    { id: "terminal", kind: "terminal", name: "Terminal", url: null, status: p.terminal ? "found" : "missing", detail: p.terminal, urgency: "helpful", install: null },
    { id: "windows", kind: "windows", name: "X11 / Wayland", url: null, status: p.raiseWindows ? "found" : "limited", detail: p.wayland ? "Wayland" : "X11", urgency: "helpful", install: null },
    { id: "tray", kind: "tray", name: "Tray", url: null, status: p.tray ? "found" : "missing", detail: null, urgency: "helpful", install: null },
    { id: "clipboard", kind: "clipboard", name: p.wayland ? "wl-clipboard" : "xclip", url: null, status: off.includes("noclip") ? "missing" : "found", detail: null, urgency: "helpful", install: off.includes("noclip") ? `sudo apt install ${p.wayland ? "wl-clipboard" : "xclip"}` : null },
    viewer("Marq", "marq", true),
    viewer("Dirq", "dirq", !off.includes("nodirq")),
    viewer("Hyqe", "hyqe", false),
    viewer("Jayq", "jayq", true),
    viewer("Xaq", "xaq", false),
    viewer("Cusq", "cusq", true),
    viewer("Maiqe", "maiqe", false),
    viewer("Trisq", "trisq", false),
    viewer("Shoqe", "shoqe", false),
    // As the backend lists them: with one tool there, the others last and quiet; with none, each is essential
    ...[["codex", "Codex", "https://developers.openai.com/codex"], ["agy", "Antigravity CLI", null]].map(([id, name, url]): Check => ({ id: `tool:${id}`, kind: "tool", name: name!, url, status: "missing", detail: null, urgency: off.includes("notool") ? "essential" : "niceToHave", install: null })),
  ]);
}

/** Whether the welcome shows at the start (its checkbox). */
export function welcomeAtStart(): Promise<boolean> {
  if (live) return invoke("welcome_at_start");
  return Promise.resolve(localStorage.getItem("codedeck.mockWelcomeOff") !== "1");
}

/** The welcome was closed; `off`: not at the next starts. */
export function welcomeDone(off: boolean): Promise<void> {
  if (live) return invoke("welcome_done", { off });
  localStorage.setItem("codedeck.mockWelcomeOff", off ? "1" : "0");
  return Promise.resolve();
}

/** The welcome's window takes the size its page needs (in the preview the browser window stays). */
export function welcomeFit(width: number, height: number): Promise<void> {
  if (live) return invoke("welcome_fit", { width: Math.ceil(width), height: Math.ceil(height) });
  return Promise.resolve();
}

/** Opens the welcome in its window (in the preview: this page as the welcome). */
export function openWelcome(): Promise<void> {
  if (live) return invoke("open_welcome");
  window.open("?view=welcome", "_blank");
  return Promise.resolve();
}

/** Opens the settings in their own window, at `section`; they need no project (src-tauri/src/settings.rs). */
export function openSettings(section?: string): Promise<void> {
  if (live) return invoke("open_settings", { section: section ?? null });
  window.open(`?view=settings${section ? `&section=${section}` : ""}`, "_blank");
  return Promise.resolve();
}

/** Opens About or the keyboard shortcuts in a window of their own (the start page has no room for them). */
export function openPanel(view: "about" | "shortcuts"): Promise<void> {
  if (live) return invoke("open_panel", { view });
  window.open(`?view=${view}`, "_blank");
  return Promise.resolve();
}

/** The tools CodeDeck supports, the default one first, for windows without a project. */
export function harnessList(): Promise<HarnessInfo[]> {
  if (live) return invoke("harness_list");
  return Promise.resolve(mockAssistant.harnesses);
}

/** Calls back when the open settings window is asked for another area. */
export function onSettingsSection(callback: (section: string) => void): () => void {
  if (live) {
    const unlisten = listen<string>("settings_section", (e) => callback(e.payload));
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** Calls back when a tool was connected or disconnected, in whichever window. */
export function onConnectionsChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("connections_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** Whether this project window shows the help on its parts now: once per start, in a window in sight, until turned off. */
let mockWindowHelpGiven = false;
export function windowHelp(): Promise<boolean> {
  if (live) return invoke("window_help");
  const due = !isOverview && JSON.parse(localStorage.getItem("codedeck.mockSettings") ?? "{}").windowHelp !== false && !mockWindowHelpGiven;
  mockWindowHelpGiven = true;
  return Promise.resolve(due);
}

/** A file of CodeDeck's own that could not be read and was moved aside (`store.rs`). */
export interface StoreProblem {
  file: string;
  /** Where its content is now; `null`: it could not be moved, and is not written over */
  keptAs: string | null;
  error: string;
}

/** The files moved aside since CodeDeck started. Preview: one with `?store=broken`. */
export function storeProblems(): Promise<StoreProblem[]> {
  if (live) return invoke("store_problems");
  const broken = new URLSearchParams(location.search).get("store") === "broken";
  return Promise.resolve(broken ? [{ file: "/home/me/.config/codedeck/projects.json", keptAs: "/home/me/.config/codedeck/projects.json.corrupt", error: "EOF while parsing a list at line 12 column 4" }] : []);
}

export function onStoreProblem(callback: (p: StoreProblem) => void): () => void {
  if (live) {
    const unlisten = listen<StoreProblem>("store_problem", (event) => callback(event.payload));
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** What the computer offers was looked at again (`checkup` with `fresh`). */
export function onPlatformChanged(callback: (p: Platform) => void): () => void {
  if (live) {
    const unlisten = listen<Platform>("platform_changed", (event) => callback(event.payload));
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

export function platform(): Promise<Platform> {
  if (live) return invoke("platform");
  return Promise.resolve(mockPlatform());
}

function mockPlatform(): Platform {
  // In the preview `?platform=wayland,notmux,noterminal,notray,nodirq` shows what CodeDeck does without them
  const off = (new URLSearchParams(window.location.search).get("platform") ?? "").split(",");
  const wayland = off.includes("wayland");
  return {
    tmux: off.includes("notmux") ? null : "tmux 3.4",
    terminal: off.includes("noterminal") ? null : "x-terminal-emulator",
    raiseWindows: !wayland,
    globalShortcuts: !wayland,
    placeWindows: !wayland,
    wayland,
    desktop: wayland ? "KDE" : "X-Cinnamon",
    tray: !off.includes("notray"),
    toggleCommand: "/usr/bin/codedeck --toggle",
  };
}

/** Opens a web address in the browser. */
export function openUrl(url: string): Promise<void> {
  if (live) return invoke("open_url", { url });
  console.info("would open", url);
  return Promise.resolve();
}


// ── The overview of all projects (docs/UEBERSICHT.md) ─────────────────────────

/** What a project window tells the overview about its project; every field optional. */
export interface ProjectSummary {
  /** Git in a few words, e.g. "3 uncommitted · ↑2"; `gitFailed` when a command failed */
  git?: string;
  gitFailed?: boolean;
  /** Files not committed yet */
  uncommitted?: number;
  /** New in the Workbench since the last look */
  news?: number;
}

/** One of my projects as the overview shows it, with its window or without. */
export interface OverviewProject {
  /** The label of its window; `null` while it has none */
  label: string | null;
  name: string;
  path: string;
  /** `#rrggbb` until the user picks a mark */
  color: string;
  /** Its sessions; `null` without a window, until sessions are kept without one */
  state: AssistantState | null;
  summary: ProjectSummary | null;
  /** Its window has the focus or had it last */
  front: boolean;
  /** On my list of projects */
  listed: boolean;
  /** Its window is loaded and shown, not hidden */
  visible: boolean;
  /** Its folder no longer exists; it can only be taken off the list */
  missing?: boolean;
  /** In the project bar of every window (E8); the others are in its dropdown */
  pinned?: boolean;
  /** Its place among the pinned in the bar; `null` until they were given places: then the order of the list */
  barPlace?: number | null;
  /** The AI configuration its last session was started with, the default of the next (a configuration folder) */
  account: string | null;
  /** Its mark as chosen; `null`: the first letter on its colour */
  mark: ProjectMarkSpec | null;
  /** Its place among the projects shown lately, 0 the newest; `null` when not among them */
  recent: number | null;
  /** What its planning files say, in one line (U8.3); `null` without any */
  plan?: PlanLine | null;
}

/** The plan of a project in one line, for the project list. */
export interface PlanLine {
  /** `M2 Limits per client`; null without a roadmap or with every stage done */
  stage: string | null;
  questions: number;
  tasks: number;
  ideas: number;
}

/** A project's mark (docs/UEBERSICHT.md): a Lucide icon, an emoji or its first letter, on a colour. */
export interface ProjectMarkSpec {
  kind: "icon" | "emoji" | "letter";
  value?: string;
  /** `#rrggbb`; missing: the project's colour */
  color?: string;
}

/** Changes one setting of one of my projects. */
export function setProject(path: string, field: "pinned" | "account" | "mark", value: unknown): Promise<void> {
  if (live) return invoke("set_project", { path, field, value });
  if (field === "pinned") {
    mockPinned = value ? [...mockPinned.filter((p) => p !== path), path] : mockPinned.filter((p) => p !== path);
    mockOverviewListeners.forEach((f) => f());
  }
  return Promise.resolve();
}

/** How this window's project looks: name, colour, mark. */
export interface ProjectLook {
  path: string;
  name: string;
  color: string;
  mark: ProjectMarkSpec | null;
  /** The configuration folder of the AI account its sessions run with, if one was chosen */
  account: string | null;
}

export function myProject(): Promise<ProjectLook | null> {
  if (live) return invoke("my_project");
  return Promise.resolve({ path: "/home/me/projects/acme/acme-orbit-api", name: "orbit-api", color: "#7f95ff", mark: { kind: "icon", value: "satellite" }, account: "/home/me/.claude" });
}

/** Sets the window's icon to these RGBA pixels (`size` × `size`). */
export function setWindowIconPixels(rgba: number[], size: number): Promise<void> {
  if (live) return invoke("set_window_icon", { rgba, size });
  return Promise.resolve();
}

/** One of my projects changed (its mark, its account): the payload is its path. */
export function onProjectChanged(callback: (path: string) => void): () => void {
  if (live) {
    const unlisten = listen<string>("project_changed", (e) => callback(e.payload));
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** The overview window shows this instead of a project. */
export const isOverview = new URLSearchParams(window.location.search).get("view") === "overview";
/** The welcome's window (`welcome.rs`) */
export const isWelcome = new URLSearchParams(window.location.search).get("view") === "welcome";
export const isSettings = new URLSearchParams(window.location.search).get("view") === "settings";
/** About or the keyboard shortcuts as a window of their own, opened from the start page; else `null` */
export const panelView = ((v) => (v === "about" || v === "shortcuts" ? v : null))(new URLSearchParams(window.location.search).get("view"));

const mockOverview = (): Omit<OverviewProject, "recent">[] => [
  // The umbrella project of the "acme" group: it holds the others, and sees a session of billing-ui
  { label: "w0", name: "acme", path: "/home/me/projects/acme", color: "#4aa3a0", state: { ...mockAssistant, sessions: mockAssistant.sessions.slice(0, 1).map((s) => ({ ...s, cwd: "billing-ui" })) }, summary: null, front: false, listed: true, visible: true, account: null, mark: null },
  { label: "w1", name: "acme-orbit-api", path: "/home/me/projects/acme/acme-orbit-api", color: "#7f95ff", state: mockAssistant, summary: { git: "3 uncommitted · ↑2", uncommitted: 3, news: 0 }, plan: { stage: "M2 Limits per client", questions: 1, tasks: 2, ideas: 2 }, front: true, listed: true, visible: true, account: "/home/me/.claude", mark: { kind: "icon", value: "satellite" } },
  {
    label: "w2",
    name: "ai-driven-development",
    path: "/home/me/projects/ai-driven-development",
    color: "#4fc9bd",
    state: { ...mockAssistant, sessions: mockAssistant.sessions.slice(0, 1).map((s) => ({ ...s, id: "x1", title: "Kapitel 3 überarbeiten", status: "idle" as const, turnDone: Date.now() - 60_000 })) },
    summary: { git: "clean", news: 3 },
    plan: { stage: null, questions: 0, tasks: 3, ideas: 0 },
    front: false,
    listed: true,
    visible: false,
    account: "/home/me/.claude-private",
    mark: { kind: "emoji", value: "🧠" },
  },
  ...(mockNested ? [{ label: null, name: "web", path: "/home/me/projects/acme/acme-orbit-api/web", color: "#c98bdb", state: null, summary: null, front: false, listed: true, visible: false, account: null, mark: null }] : []),
  { label: null, name: "billing-ui", path: "/home/me/projects/acme/billing-ui", color: "#c3cf6c", state: null, summary: null, front: false, listed: true, visible: false, account: null, mark: null },
  // Not pinned: qiew has a finished turn nobody looked at yet (it shows for a while in the bar), tasqlet is quiet
  {
    label: "w3",
    name: "qiew",
    path: "/home/me/projects/qiew",
    color: "#b98fc9",
    state: { ...mockAssistant, sessions: mockAssistant.sessions.slice(0, 1).map((s) => ({ ...s, id: "q1", title: "Marq comments", status: "idle" as const, turnDone: Date.now() - 120_000 })) },
    summary: null,
    front: false,
    listed: true,
    visible: false,
    account: null,
    mark: null,
  },
  { label: null, name: "tasqlet", path: "/home/me/projects/tasqlet", color: "#7a9a6a", state: null, summary: null, front: false, listed: true, visible: false, account: null, mark: null },
];

const mockBusyOverview = (): Omit<OverviewProject, "recent">[] => {
  const [works, asks] = [mockAssistant.sessions[0], mockAssistant.sessions.find((s) => s.status === "waiting")!];
  const ended = (id: string, title: string, minutes: number, seen = true): Session => ({ ...works, id, title, alive: true, status: "idle", step: null, report: "The change is in, all tests pass.", seen, turnDone: Date.now() - minutes * 60_000, last: Date.now() - minutes * 60_000 });
  const more: Record<string, Session[]> = {
    tasqlet: [ended("b1", "Icon variants", 12), ended("b2", "Sort by due date", 130), { ...works, id: "b3", title: "Reminders", step: "Edit src/remind.ts" }, ended("b4", "Print view", 95, false)],
    "billing-ui": [ended("b5", "Invoice footer", 41), ended("b6", "Rounding of taxes", 300), { ...asks, id: "b7", title: "Export as CSV", message: "Semicolon or comma as the separator?" }, { ...works, id: "b8", title: "Dark theme", step: "npm test" }],
    qiew: [ended("b9", "Slides in full screen", 75), ended("b10", "Table of contents", 400), ended("b11", "Search in lists", 7, false)],
  };
  return mockOverview().map((p) => (more[p.name] ? { ...p, state: { ...mockAssistant, sessions: [...(p.state?.sessions ?? []), ...more[p.name]] } } : p));
};

/** Pinned projects of the preview; `?pins=none` starts as before the bar, without any */
let mockPinned: string[] = new URLSearchParams(window.location.search).get("pins") === "none" ? [] : ["/home/me/projects/acme/acme-orbit-api", "/home/me/projects/ai-driven-development", "/home/me/projects/acme/billing-ui"];

export function overviewState(): Promise<OverviewProject[]> {
  if (live) return invoke("overview_state");
  // `?projects=none`: the first start, an empty list
  if (new URLSearchParams(window.location.search).get("projects") === "none") return Promise.resolve([]);
  // `?projects=quiet`: no session runs in any of them
  if (new URLSearchParams(window.location.search).get("projects") === "quiet") return Promise.resolve(mockOverview().map((p) => ({ ...p, state: null, recent: null })));
  // `?projects=busy`: sessions of every kind in the others too: read lately, at rest for hours, asking, at work
  if (new URLSearchParams(window.location.search).get("projects") === "busy")
    return Promise.resolve(mockBusyOverview().map((p, i) => ({ ...p, state: p.state && mockWithWays(p.state), recent: i })));
  // `?projects=missing`: the folder of a pinned project is gone
  const missing = new URLSearchParams(window.location.search).get("projects") === "missing";
  const all = mockOverview().map((p) => ({ ...p, missing: missing && p.name === "billing-ui", state: p.state && mockWithWays(p.state), pinned: mockPinned.includes(p.path), barPlace: mockPinned.includes(p.path) ? mockPinned.indexOf(p.path) : null, recent: mockRecent.indexOf(p.path) >= 0 ? mockRecent.indexOf(p.path) : null }));
  // The preview keeps a dragged or sorted order as the backend would
  const rank = (p: OverviewProject) => (mockOrder.indexOf(p.path) + 1 || Infinity) + (p.listed ? 0 : 1e6);
  return Promise.resolve(mockOrder.length ? [...all].sort((a, b) => rank(a) - rank(b)) : all);
}

let mockOrder: string[] = [];
/** Projects shown lately in the preview, newest first (the backend's recent.json) */
const mockRecent = ["/home/me/projects/acme/acme-orbit-api", "/home/me/projects/acme/billing-ui"];
const mockOverviewListeners = new Set<() => void>();

/** Something the overview shows changed: ask again. */
export function onOverviewChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("overview_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  mockOverviewListeners.add(callback);
  return () => void mockOverviewListeners.delete(callback);
}

/** Puts my projects in this order (dragged in the overview). */
export function reorderProjects(paths: string[]): Promise<void> {
  if (live) return invoke("reorder_projects", { paths });
  mockOrder = paths;
  mockOverviewListeners.forEach((f) => f());
  return Promise.resolve();
}

/** Pins several projects to the bar or takes them off; one after the other, as each goes to its end. */
export async function pinProjects(paths: string[], on: boolean): Promise<void> {
  for (const path of paths) await setProject(path, "pinned", on);
}

/** Puts the pinned projects in this order in the project bar; the list keeps its own. */
export function reorderBar(paths: string[]): Promise<void> {
  if (live) return invoke("reorder_bar", { paths });
  mockPinned = paths;
  mockOverviewListeners.forEach((f) => f());
  return Promise.resolve();
}

/** Sorts my projects once by name (groups by their folder, in each the projects); afterwards dragging goes on from that order. */
export function sortProjects(): Promise<void> {
  if (live) return invoke("sort_projects");
  const name = (p: Omit<OverviewProject, "recent">) => p.path.toLowerCase();
  mockOrder = mockOverview()
    .filter((p) => p.listed)
    .sort((a, b) => name(a).localeCompare(name(b)) || a.path.localeCompare(b.path))
    .map((p) => p.path);
  mockOverviewListeners.forEach((f) => f());
  return Promise.resolve();
}

/** The project window tells the overview about its project. */
export function reportSummary(summary: ProjectSummary): Promise<void> {
  if (live) return invoke("report_summary", { summary });
  return Promise.resolve();
}

/** Puts a project on my list, without a window. */
export function addProject(path: string): Promise<void> {
  if (live) return invoke("add_project", { path });
  return Promise.resolve();
}

/** Puts every folder inside a folder on my list: how many were new, how many there already. */
export function addProjectsIn(path: string): Promise<[number, number]> {
  if (live) return invoke("add_projects_in", { path });
  return Promise.resolve([2, 1]);
}

/** Takes a project off my list; nothing on disk changes. */
export function removeProject(path: string): Promise<void> {
  if (live) return invoke("remove_project", { path });
  return Promise.resolve();
}

/** Opens a project's window, or brings it to the front. */
export function showProject(path: string, view?: string): Promise<void> {
  if (live) return invoke("show_project", { path, view: view ?? null });
  return Promise.resolve();
}

/** Hides a loaded project window, or shows it again in front. */
export function toggleProjectWindow(label: string): Promise<void> {
  if (live) return invoke("toggle_project_window", { label });
  return Promise.resolve();
}

// ── Accounts (step 3.2) ───────────────────────────────────────────────────────

/** A tool's account (for Claude Code a configuration folder) with what the user set for it. */
export interface Account {
  harness: string;
  /** Its configuration folder: sessions and projects name it by this */
  dir: string;
  name: string;
  /** `#rrggbb` */
  color: string;
  /** Its mark, on a hexagon: as chosen, else its tool's main sign (`agent-<tool id>`); `null`: its first letter */
  mark: ProjectMarkSpec | null;
  /** The desktop app's data folder for it; `null`: the app's default */
  desktopProfile: string | null;
  /** The default model for new sessions of this account; `null`: the tool's default */
  defaultModel: string | null;
  /** in use (has sessions) · not used yet · looks like a backup copy */
  kind: "used" | "unused" | "backup";
  connected: boolean;
}

const mockAccounts: Account[] = [
  { harness: "claude", dir: "/home/me/.claude", name: "Work", color: "#7f95ff", mark: { kind: "icon", value: "briefcase" }, desktopProfile: "/home/me/.config/claude-desktop-work", defaultModel: null, kind: "used", connected: true },
  { harness: "claude", dir: "/home/me/.claude-private", name: "Private", color: "#4fc9bd", mark: { kind: "icon", value: "house" }, desktopProfile: null, defaultModel: null, kind: "used", connected: false },
  { harness: "codex", dir: "/home/me/.codex", name: "codex", color: "#e8a33d", mark: { kind: "icon", value: "agent-codex" }, desktopProfile: null, defaultModel: null, kind: "used", connected: true },
  { harness: "agy", dir: "/home/me/.gemini", name: "Antigravity", color: "#5fb3a3", mark: { kind: "icon", value: "agent-agy" }, desktopProfile: null, defaultModel: null, kind: "used", connected: false },
  { harness: "claude", dir: "/home/me/.claude-cleanup-2026", name: "claude-cleanup-2026", color: "#e391d0", mark: { kind: "icon", value: "agent-claude" }, desktopProfile: null, defaultModel: null, kind: "backup", connected: false },
];
const mockAccountListeners = new Set<() => void>();

export function accountsList(): Promise<Account[]> {
  if (live) return invoke("accounts_list");
  return Promise.resolve(mockAccounts.map((a) => ({ ...a })));
}

/** Changes an account's name, colour, desktop profile or default model (`null`: back to the default). */
export function setAccount(dir: string, field: "name" | "color" | "desktopProfile" | "defaultModel" | "mark", value: unknown): Promise<void> {
  if (live) return invoke("set_account", { dir, field, value });
  const a = mockAccounts.find((x) => x.dir === dir);
  if (a) Object.assign(a, { [field]: value ?? (field === "name" ? dir.split("/").pop()!.replace(/^\./, "") : null) });
  mockAccountListeners.forEach((l) => l());
  return Promise.resolve();
}

/** Moves a configuration folder that looks like a backup, or was never used, to the trash. */
export function trashAccount(dir: string): Promise<void> {
  if (live) return invoke("trash_account", { dir });
  mockAccounts.splice(mockAccounts.findIndex((a) => a.dir === dir), 1);
  mockAccountListeners.forEach((l) => l());
  return Promise.resolve();
}

/** Makes a profile of the tool's desktop app for an account: the app starts with a folder of its
 *  own to sign in, and the account keeps it. */
export function createDesktopProfile(dir: string): Promise<string> {
  if (live) return invoke("create_desktop_profile", { dir });
  const profile = `/home/me/.config/claude-desktop-${dir.split("/").pop()?.replace(/^\./, "")}`;
  const account = mockAccounts.find((a) => a.dir === dir);
  if (account) account.desktopProfile = profile;
  mockAccountListeners.forEach((l) => l());
  return Promise.resolve(profile);
}

/** The desktop app's profiles found on this computer. */
export function desktopProfiles(): Promise<string[]> {
  if (live) return invoke("desktop_profiles");
  return Promise.resolve(["/home/me/.config/Claude", "/home/me/.config/claude-desktop-work"]);
}

export function onAccountsChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("accounts_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  mockAccountListeners.add(callback);
  return () => mockAccountListeners.delete(callback);
}

/** Starts a session in tmux: a new conversation (`fresh`), else the last one continues. The tmux
 *  session's name, or `null` when one runs there already. */
/** Starts a session of a project in tmux; a new one (`fresh`) may get its first prompt and start only reading. */
export function startSession(project: string, fresh: boolean, prompt?: string, readOnly?: boolean, deck?: boolean, model?: string | null): Promise<string | null> {
  if (live) return invoke("start_session", { project, fresh, prompt: prompt ?? null, readOnly: readOnly ?? null, deck: deck ?? null, model: model ?? null });
  return Promise.resolve(`codedeck-${project.split("/").pop()}`);
}

/** Stops a session in tmux (its conversation is kept); with `restart` it starts again at once. */
export function stopSession(project: string, session: string, restart: boolean): Promise<void> {
  if (live) return invoke("stop_session", { project, session, restart });
  // The preview: the session ends (and is "Earlier"), so that what follows an end can be seen
  if (!restart) {
    mockAssistant.sessions = mockAssistant.sessions.map((s) => (s.id === session ? { ...s, status: "ended" as const } : s));
    mockAssistantListeners.forEach((cb) => cb(mockWithWays(mockAssistant)));
  }
  return Promise.resolve();
}

/** Goes into a session: in the tool's desktop app, or in a terminal. */
/** Goes into a session: its desktop app, its terminal, or `auto` (the desktop app where it is reachable there, its log asked too; else the terminal). */
export function openSession(project: string, session: string, door: "desktop" | "terminal" | "browser" | "auto"): Promise<void> {
  if (live) return invoke("open_session", { project, session, door });
  // As the backend does: going into it is looking at it
  return sessionSeen(session);
}

/** Brings a project's window to the front, with a view of its deck open if given. */
export function focusProject(label: string, view?: string): Promise<void> {
  if (live) return invoke("focus_project", { label, view: view ?? null });
  return Promise.resolve();
}

/** Ends CodeDeck with all its windows. */
export function quit(): Promise<void> {
  if (live) return invoke("quit");
  return Promise.resolve();
}

/** Shows or hides the overview (Ctrl+Alt+L). */
export function toggleOverview(): Promise<void> {
  if (live) return invoke("toggle_overview");
  window.open("?view=overview", "_blank", "width=340,height=800");
  return Promise.resolve();
}

/** The overview in a window of its own beside the projects (`true`), or over them again; kept for the next start. */
export async function setOverviewApart(apart: boolean): Promise<void> {
  if (live) return invoke("set_overview_apart", { apart });
  await setMachineSetting("overviewApart", apart || null);
  if (apart && !isOverview) window.open("?view=overview", "codedeck-overview", "width=1280,height=800");
}

/** The overview's own window to the front. */
export function overviewToFront(): Promise<void> {
  if (live) return invoke("overview_to_front");
  window.open("?view=overview", "codedeck-overview", "width=1280,height=800");
  return Promise.resolve();
}

/** The overview asks this project window to open a view of its deck. */
export function onOpenView(callback: (view: string) => void): () => void {
  if (live) {
    const unlisten = listen<string>("open_view", (e) => callback(e.payload));
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** Where the window is to arrive, when it was opened for a session (`src/arrival.ts`); told once. */
export function arrival(): Promise<string | null> {
  if (live) return invoke("arrival");
  return Promise.resolve(null);
}

/** A global shortcut and who holds it (docs/SEITENLEISTE.md, "Tastenkürzel"). */
export interface GlobalShortcut {
  keys: string;
  /** The one global shortcut left (Ctrl+Alt+L) */
  action: "toFront";
  /** here: CodeDeck holds it (for all its windows) · taken: another program · unsupported: Wayland */
  state: "here" | "taken" | "unsupported";
}

export function globalShortcuts(): Promise<GlobalShortcut[]> {
  if (live) return invoke<{ keys: GlobalShortcut[] }>("global_shortcuts").then((s) => s.keys);
  const state = mockPlatform().wayland ? "unsupported" : "here";
  return Promise.resolve([
    { keys: "Ctrl+Alt+L", action: "toFront", state },
  ]);
}

/** Calls back when a global shortcut was taken or lost. */
export function onShortcutsChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("shortcuts_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** One line of the project's journal (`journal.rs`): an event of a session, or a window opening the project. */
export interface JournalLine {
  /** Unix milliseconds */
  at: number;
  /** `prompt_submitted`, `before_write`, `after_write`, `waiting`, `turn_done`, `session_started`, `session_ended`, or `opened` */
  kind: string;
  session?: string;
  /** Project-relative where it lies in the project */
  file?: string;
  tool?: string;
  /** The prompt or the message, shortened */
  text?: string;
  /** With `turn_done`, when the tool says it: what still runs in the background */
  background?: { id: string; kind: string; text: string }[];
  /** With a prompt the tool made itself: the background task whose end it announces */
  taskEnded?: string;
  /** With `waiting` for a permission: the step it asks about, e.g. `Bash cargo test --all` */
  about?: string;
}

/** What happened in the project since `since` (Unix milliseconds), oldest first. */
export function journalLines(since: number): Promise<JournalLine[]> {
  if (live) return invoke("journal_lines", { since });
  const now = Date.now();
  const min = (m: number) => now - m * 60_000;
  const [a, b, c] = ["b07e11d4-6c3a-4f2e-8d90-1a2b3c4d5e6f", "3f9c2a71-0d2e-4b1c-9a55-7f1e2c3d4b5a", "c41d7e02-5b9f-4a3c-8e21-9d0f1a2b3c4d"];
  const lines: JournalLine[] = [
    { at: min(1530), kind: "prompt_submitted", session: c, text: "Make a release 0.4.18" },
    { at: min(1528), kind: "after_write", session: c, file: "CHANGELOG.md", tool: "Edit" },
    { at: min(1527), kind: "after_write", session: c, file: "package.json", tool: "Edit" },
    { at: min(1526), kind: "waiting", session: c, text: "Claude needs your permission to use Bash", about: "Bash cargo test" },
    { at: min(1512), kind: "turn_done", session: c, text: "Version set, changelog written, tag v0.4.18 pushed." },
    { at: min(190), kind: "opened" },
    { at: min(180), kind: "session_started", session: c },
    { at: min(178), kind: "prompt_submitted", session: c, text: "Add defaults to the config loader" },
    { at: min(176), kind: "after_write", session: c, file: "src/config.rs", tool: "Edit" },
    { at: min(172), kind: "turn_done", session: c, text: "Defaults now come from the environment, with the old values as fallback.", background: [{ id: "c1", kind: "shell", text: "npm run dev" }] },
    { at: min(95), kind: "prompt_submitted", session: a, text: "Refresh the API docs for the limiter" },
    { at: min(92), kind: "after_write", session: a, file: "docs/api.md", tool: "Write" },
    { at: min(88), kind: "waiting", session: a, text: "Claude needs your permission to use Bash", about: "Bash cargo test --all -- --nocapture" },
    { at: min(80), kind: "after_write", session: a, file: "docs/limits.md", tool: "Write" },
    { at: min(74), kind: "turn_done", session: a, text: "docs/limits.md now explains 429 and Retry-After; docs/api.md links to it.", background: [{ id: "b1", kind: "shell", text: "Build the deb" }] },
    { at: min(61), kind: "prompt_submitted", session: a, text: "Background task finished", taskEnded: "b1" },
    { at: min(59), kind: "turn_done", session: a },
    { at: min(40), kind: "prompt_submitted", session: b, text: "Per-client rate limit for orders" },
    { at: min(36), kind: "after_write", session: b, file: "src/middleware/rate_limit.rs", tool: "Edit" },
    { at: min(35), kind: "after_write", session: b, file: "src/routes/orders.rs", tool: "Edit" },
    { at: min(22), kind: "turn_done", session: b, text: "The limiter is in place for create_order; tests follow in the next turn." },
    { at: min(20), kind: "prompt_submitted", session: b, text: "Held orders in the fixture should not count against the limit." },
    { at: min(6), kind: "after_write", session: b, file: "tests/rate_limit.rs", tool: "Edit" },
  ];
  return Promise.resolve(lines.filter((l) => l.at >= since));
}

/** What helps to find out what went wrong, as text (program, desktop, connections, last hook messages). */
export function diagnostics(): Promise<string> {
  if (live) return invoke("diagnostics");
  return Promise.resolve(
    "CodeDeck 0.1.1 (fdffba4) · Preview · x11 · X-Cinnamon\nProject: ~/projects/orbit-api\nWindows: 1\nConnections:\n  claude ~/.claude: connected\nGlobal shortcuts: Ctrl+Alt+L here\nLast hook messages (0 of 0):\n",
  );
}

/** The settings of this machine every window shares (`~/.config/codedeck/settings.json`). */
export function machineSettings(): Promise<Record<string, unknown>> {
  if (live) return invoke("machine_settings");
  return Promise.resolve(JSON.parse(localStorage.getItem("codedeck.mockSettings") ?? "{}"));
}

/** Sets one machine setting (`null` removes it); the other windows are told. */
export function setMachineSetting(key: string, value: unknown): Promise<void> {
  if (live) return invoke("set_machine_setting", { key, value });
  const all = JSON.parse(localStorage.getItem("codedeck.mockSettings") ?? "{}");
  if (value === null) delete all[key];
  else all[key] = value;
  localStorage.setItem("codedeck.mockSettings", JSON.stringify(all));
  // As the app does (`window::settings_changed`): whoever shows a setting hears that it changed
  settingsListeners.forEach((l) => l());
  return Promise.resolve();
}

/** How the window of a project is divided, in pixels; a missing width means the default. */
export interface Layout {
  files?: number;
  right?: number;
  /** The file list is folded to its rail (missing: folded); `files` keeps the width it comes back with */
  filesFolded?: boolean;
}

/** The division the user left the project with (`~/.config/codedeck/layouts.json`). */
export function layoutOf(project: string): Promise<Layout | null> {
  if (live) return invoke("layout", { project });
  const all = JSON.parse(localStorage.getItem("codedeck.mockLayouts") ?? "{}");
  return Promise.resolve(all[project] ?? null);
}

/** Remembers the division for the next start; `null` goes back to the default. */
export function setLayout(project: string, value: Layout | null): Promise<void> {
  if (live) return invoke("set_layout", { project, value });
  const all = JSON.parse(localStorage.getItem("codedeck.mockLayouts") ?? "{}");
  if (value === null) delete all[project];
  else all[project] = value;
  localStorage.setItem("codedeck.mockLayouts", JSON.stringify(all));
  return Promise.resolve();
}

/** Calls back when another window changed a setting of this machine (language, notifications). */
const settingsListeners = new Set<() => void>();

export function onSettingsChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("settings_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  settingsListeners.add(callback);
  return () => void settingsListeners.delete(callback);
}

/** A session started in tmux that has not reported yet: it may wait for a question. */
export interface PendingSession {
  /** The tmux session's name */
  name: string;
  id: string;
  /** When it was started (Unix ms): at first it starts, after a while it probably waits */
  since: number;
  /** The command it was started with, if CodeDeck kept it */
  command: string | null;
  /** It can be opened in a terminal here (a terminal program was found) */
  door: boolean;
  /** Its tool started and waits for the first prompt, before which it reports nothing (Codex) */
  ready: boolean;
  /** Started led from the deck: nothing to answer in its terminal */
  deck?: boolean;
  /** The role it was started in and the title CodeDeck gave it, for a handover */
  role: string | null;
  subject: string | null;
}

/** The sessions CodeDeck started in tmux for a project that nothing was heard of yet. */
export function pendingSessions(project: string): Promise<PendingSession[]> {
  if (live) return invoke("pending_sessions", { project });
  const name = `codedeck-${project.split("/").pop()}-2`;
  return Promise.resolve([{ name, id: "pending-mock", since: Date.now() - 60_000, command: mockStartCommand(project, name), door: !!mockPlatform().terminal, ready: new URLSearchParams(location.search).get("tool") === "codex", role: null, subject: null }]);
}

function mockStartCommand(project: string, name: string): string {
  const base = project.split("/").pop();
  return `tmux new-session -d -s ${name} -c ${project} -e CODEDECK_SESSION=3f9c2a71-0000-4000-8000-000000000000 -e CLAUDE_CONFIG_DIR=/home/me/.claude-work -- /bin/bash -lc 'exec claude --resume 3f9c2a71-0000-4000-8000-000000000000 -n ${base} --remote-control ${base}'`;
}

/** How a session CodeDeck started in tmux was started and how it is ended; `null` for one it did not start. */
export interface SessionCommands {
  /** `null` when it was started before CodeDeck kept the command */
  start: string | null;
  /** The tool's part of it, to be read at a glance */
  tool: string | null;
  stop: string;
}

export function sessionCommands(project: string, name: string): Promise<SessionCommands | null> {
  if (live) return invoke("session_commands", { project, name });
  const base = project.split("/").pop();
  return Promise.resolve({
    start: mockStartCommand(project, name),
    tool: `claude --resume 3f9c2a71-0000-4000-8000-000000000000 -n ${base} --remote-control ${base}`,
    stop: `tmux kill-session -t =${name}`,
  });
}

/** Whether CodeDeck starts at login (in the tray), and with which program. */
export interface AutostartState {
  on: boolean;
  /** The program the entry starts */
  program: string | null;
  /** Whether that is the program running now */
  this: boolean;
  /** Whether the program running now is a development build (it needs the dev server, so it cannot start at login) */
  dev: boolean;
  /** Whether the entry starts a development build: at login its windows stay empty */
  needs_server: boolean;
}

export function autostartState(): Promise<AutostartState> {
  if (live) return invoke("autostart_state");
  const on = localStorage.getItem("codedeck.mockAutostart") === "1";
  return Promise.resolve({ on, program: on ? "/usr/bin/codedeck" : null, this: true, dev: false, needs_server: false });
}

export function setAutostart(on: boolean): Promise<AutostartState> {
  if (live) return invoke("set_autostart", { on });
  localStorage.setItem("codedeck.mockAutostart", on ? "1" : "0");
  return autostartState();
}

/** A session was started in tmux somewhere: its row can show at once. */
export function onSessionsStarted(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("sessions_started", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  return () => {};
}

/** Opens such a session in a terminal (to answer what it asks), or ends it. */
export function pendingSession(project: string, name: string, end: boolean): Promise<void> {
  if (live) return invoke("pending_session", { project, name, end });
  return Promise.resolve();
}

// ---------------------------------------------------------------- web access (docs/WEBZUGRIFF.md)

export interface WebDevice {
  id: string;
  name: string;
  pairedMs: number;
  seenMs: number;
}

export interface WebStatus {
  on: boolean;
  running: boolean;
  /** The port asked for */
  port: number;
  /** The port it got, another when that one was taken */
  portUsed: number | null;
  host: string;
  /** The address devices are sent to */
  address: string | null;
  error: string | null;
  devices: WebDevice[];
}

export interface WebPairing {
  code: string;
  /** What the QR code holds */
  url: string;
  svg: string;
  untilMs: number;
}

const mockWeb: WebStatus = { on: false, running: false, port: 7420, portUsed: null, host: "bert-desktop", address: null, error: null, devices: [{ id: "c1", name: "Chromebook · Chrome", pairedMs: Date.now() - 5 * 86400000, seenMs: Date.now() - 2 * 86400000 }] };
const mockWebListeners = new Set<() => void>();
const mockWebChanged = () => mockWebListeners.forEach((f) => f());

export function webStatus(): Promise<WebStatus> {
  if (live) return invoke("web_status");
  return Promise.resolve({ ...mockWeb, devices: [...mockWeb.devices] });
}

/** Switches web access on or off; `port` changes the port asked for. */
export function webSwitch(on: boolean, port?: number): Promise<void> {
  if (live) return invoke("web_switch", { on, port: port ?? null });
  Object.assign(mockWeb, { on, running: on, port: port ?? mockWeb.port, portUsed: on ? (port ?? mockWeb.port) : null, address: on ? "192.168.178.20" : null });
  mockWebChanged();
  return Promise.resolve();
}

/** A one-time code and QR code for pairing a device. */
export function webPair(): Promise<WebPairing> {
  if (live) return invoke("web_pair");
  const url = `http://192.168.178.20:${mockWeb.port + 1}/?code=K7Q4-M2XP`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" width="200" height="200"><rect width="29" height="29" fill="#fff"/><path d="M2 2h7v7H2zM20 2h7v7h-7zM2 20h7v7H2z" fill="none" stroke="#000" stroke-width="1"/><path d="M4 4h3v3H4zM22 4h3v3h-3zM4 22h3v3H4zM12 12h5v5h-5z" fill="#000"/></svg>`;
  return Promise.resolve({ code: "K7Q4-M2XP", url, svg, untilMs: Date.now() + 5 * 60000 });
}

/** The address of one session in the web view, with a QR code for a paired phone. */
export function webSessionLink(session: string): Promise<{ url: string; svg: string }> {
  if (live) return invoke("web_session_link", { session });
  const url = `https://${mockWeb.address ?? "192.168.178.20"}:${mockWeb.port}/?session=${session}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" width="160" height="160"><rect width="29" height="29" fill="#fff"/><path d="M2 2h7v7H2zM20 2h7v7h-7zM2 20h7v7H2z" fill="none" stroke="#000" stroke-width="1"/><path d="M4 4h3v3H4zM22 4h3v3h-3zM4 22h3v3H4zM12 12h5v5h-5zM20 14h2v6h-2zM14 20h4v2h-4z" fill="#000"/></svg>`;
  return Promise.resolve({ url, svg });
}

/** Something pasted into the prompt field: a picture to go along (`media`, `data`) or a file by its path. */
export interface Pasted {
  name: string;
  path?: string;
  media?: string;
  data?: string;
}

/** What a paste brings from the system's clipboard (screenshots, files copied in a file manager);
 *  `text` is the plain text the paste event saw. Empty: it is plain text after all. */
export function clipboardPaste(text: string | null): Promise<Pasted[]> {
  if (live) return invoke("clipboard_paste", { text });
  // Preview: a copied file list stands for itself, no text for a screenshot
  if (text?.startsWith("file://")) return Promise.resolve(text.split("\n").map((l) => ({ name: l.split("/").pop() ?? l, path: l.slice(7) })));
  if (text) return Promise.resolve([]);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPv/HwAFhQKA0xV0WAAAAABJRU5ErkJggg==";
  return Promise.resolve([{ name: "pasted.png", media: "image/png", data: png }]);
}

/** Removes a paired device, or all (`null`). */
export function webUnpair(id: string | null): Promise<void> {
  if (live) return invoke("web_unpair", { id });
  mockWeb.devices = id ? mockWeb.devices.filter((d) => d.id !== id) : [];
  mockWebChanged();
  return Promise.resolve();
}

export function webRenameDevice(id: string, name: string): Promise<void> {
  if (live) return invoke("web_rename_device", { id, name });
  mockWeb.devices = mockWeb.devices.map((d) => (d.id === id ? { ...d, name } : d));
  mockWebChanged();
  return Promise.resolve();
}

/** Calls back when web access changed: started, stopped, a device paired or removed. */
export function onWebChanged(callback: () => void): () => void {
  if (live) {
    const unlisten = listen("web_changed", () => callback());
    return () => void unlisten.then((stop) => stop());
  }
  mockWebListeners.add(callback);
  return () => void mockWebListeners.delete(callback);
}
