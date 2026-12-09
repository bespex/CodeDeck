// Drafts as units (E5, docs/ENTSCHLACKEN.md 5): a folder right below `.scratch/` with something to look
// at on its top is one draft. The files at its top are its entry points (index.* first, variants and
// components beside it), everything in its subfolders is its assets. Files right in `.scratch/` and
// folders with nothing to look at (scripts, data, logs) are loose files; the start rule asks for a
// folder per draft, not per throwaway script. CodeDeck's own folders (handovers, reviews) and backups
// are no drafts either. Pure, so `tools/drafts-test.mjs` tests it; the same rule as `draft_of` in
// `scratch.rs`, which lets a draft expire as a whole.

import type { WorkFile } from "./backend";
import { baseName } from "./paths.ts";

const DIR = ".scratch";

/** What a viewer of be spex or the browser shows; the same as `VIEWABLE` in `scratch.rs`. */
const VIEWABLE = new Set(["html", "htm", "md", "markdown", "txt", "pdf", "tsx", "jsx", "csv", "tsv", "png", "jpg", "jpeg", "gif", "webp", "svg"]);
/** Folders CodeDeck writes itself; the same as `OWN` in `scratch.rs`. */
const OWN_FOLDERS = ["handovers", "reviews"];

const extOf = (path: string) => {
  const name = baseName(path);
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
};
const viewable = (path: string) => VIEWABLE.has(extOf(path));
export const isPicture = (path: string) => ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(extOf(path));
const backupName = (name: string) => /backup|\.git$/i.test(name);

export interface Draft {
  /** The folder, project-relative (`.scratch/<name>`) */
  path: string;
  /** The folder's name */
  name: string;
  /** Its entry points, index.* first */
  entries: WorkFile[];
  /** Everything else in it: files at its top with nothing to look at, and its subfolders */
  assets: WorkFile[];
  size: number;
  /** Its newest change, ms */
  modified: number;
}

export interface Drafts {
  /** Newest first */
  drafts: Draft[];
  /** Right in `.scratch/`, or in a folder without anything to look at */
  loose: WorkFile[];
  /** In CodeDeck's own folders: handovers and reviews */
  own: WorkFile[];
}

/** index.* first, then by name as people count (variant-2 before variant-10). */
const entryOrder = (a: WorkFile, b: WorkFile) => {
  const ia = /\/index\.[^/]+$/i.test(a.path) ? 0 : 1;
  const ib = /\/index\.[^/]+$/i.test(b.path) ? 0 : 1;
  return ia - ib || a.path.localeCompare(b.path, undefined, { numeric: true });
};

export function draftsOf(files: WorkFile[]): Drafts {
  const folders = new Map<string, WorkFile[]>();
  const loose: WorkFile[] = [];
  const own: WorkFile[] = [];
  for (const f of files) {
    // A backup is listed as one entry with its count of files; it is tidied up, never shown
    if (f.files !== undefined || !f.path.startsWith(`${DIR}/`)) continue;
    const parts = f.path.slice(DIR.length + 1).split("/");
    if (parts.slice(0, -1).some(backupName)) continue;
    if (parts.length === 1) loose.push(f);
    else if (OWN_FOLDERS.includes(parts[0])) own.push(f);
    else folders.set(parts[0], [...(folders.get(parts[0]) ?? []), f]);
  }
  const drafts: Draft[] = [];
  for (const [name, list] of folders) {
    const path = `${DIR}/${name}`;
    const top = (f: WorkFile) => !f.path.slice(path.length + 1).includes("/");
    const entries = list.filter((f) => top(f) && viewable(f.path)).sort(entryOrder);
    if (entries.length === 0) {
      loose.push(...list);
      continue;
    }
    drafts.push({
      path,
      name,
      entries,
      assets: list.filter((f) => !entries.includes(f)),
      size: list.reduce((n, f) => n + f.size, 0),
      modified: Math.max(...list.map((f) => f.modified)),
    });
  }
  const newest = (a: { modified: number }, b: { modified: number }) => b.modified - a.modified;
  return { drafts: drafts.sort(newest), loose: loose.sort(newest), own: own.sort(newest) };
}

/** A folder's name as words, when its content has no title: `werkbank-neu_2` → `Werkbank neu 2`. */
export function readableName(name: string): string {
  const words = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : name;
}

/** Where the assets of a draft lie, for one quiet line: `assets/, shots/ (6 files)`. */
export function assetFolders(draft: Draft): string[] {
  const folders = new Set<string>();
  for (const f of draft.assets) {
    const rest = f.path.slice(draft.path.length + 1);
    if (rest.includes("/")) folders.add(`${rest.slice(0, rest.indexOf("/"))}/`);
  }
  return [...folders].sort();
}

/**
 * Where a draft goes in the project by default (T23): `docs/` for writing, `design/` for pages,
 * components and pictures, else the project's top. Changed in the dialog as one likes.
 */
export function suggestedDir(draft: Draft): string {
  const ext = extOf(draft.entries[0]?.path ?? "");
  if (["md", "markdown", "txt", "pdf"].includes(ext)) return "docs";
  if (["html", "htm", "tsx", "jsx", "png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "design";
  return "";
}

/** The project's folders from its files, sorted; the scratch folder and git's own are no place to move to. */
export function foldersOf(files: string[]): string[] {
  const found = new Set<string>();
  for (const path of files) {
    const parts = path.split("/");
    if (parts[0] === DIR || parts[0] === ".git") continue;
    for (let i = 1; i < parts.length; i++) found.add(parts.slice(0, i).join("/"));
  }
  return [...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
