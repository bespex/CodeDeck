// The scratch folder (`.scratch/` in the project, a tile of the Workbench view): what sessions made
// that is not part of the project yet. Its files are moved into the project by dragging them onto a
// folder of the file list; the outcome is told in the Workbench view, wherever the drop happened.

import { createContext } from "react";
import { store } from "./store";
import { scratchMove, setMachineSetting } from "./backend";
import { shownProject } from "./projectMemory";
import { baseName } from "./paths";
import { followMachine } from "./machine";

/** What a dragged scratch file carries: its project-relative path. */
export const SCRATCH_DRAG = "application/x-codedeck-scratch";

export const SCRATCH_DIR = ".scratch";
export const inScratch = (path: string) => path === SCRATCH_DIR || path.startsWith(`${SCRATCH_DIR}/`);
/**
 * A change on disk that touched nothing but the scratch folder. Git ignores that folder (CodeDeck
 * excludes it in every repository of the project), so the status, the working diff and the markers
 * stay as they are: whoever reads those from git passes such a change over.
 */
export const onlyScratch = (change: { paths: string[] }) => change.paths.length > 0 && change.paths.every(inScratch);

/** The last move and how it went, for the view to say. */
export interface Moved {
  /** The project it happened in: a window switched to another one does not say it there */
  project: string | null;
  from: string;
  to: string | null;
  error: string | null;
}

const last = store<Moved | null>(null);

/** Moves a scratch file or a draft folder into `dir` of the project (`""` for the root), under its own name; how it went. */
export async function moveIntoProject(from: string, dir: string, name = baseName(from)): Promise<Moved> {
  const to = dir ? `${dir}/${name}` : name;
  const project = shownProject();
  let moved: Moved;
  try {
    moved = { project, from, to: await scratchMove(from, to), error: null };
  } catch (e) {
    moved = { project, from, to: null, error: String(e) };
  }
  last.set(moved);
  return moved;
}

export function useLastMove(): Moved | null {
  const moved = last.use();
  return moved && moved.project === shownProject() ? moved : null;
}

/** What a scratch file is, by its name: the scratch line counts them (U8.4); the expiry will go by it (U8.5). */
export type ScratchKind = "draft" | "image" | "script" | "data" | "backup" | "other";

const KIND_BY_EXT: Record<string, ScratchKind> = {
  md: "draft", txt: "draft", html: "draft", htm: "draft", pdf: "draft",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image",
  py: "script", sh: "script", js: "script", mjs: "script", ts: "script", rs: "script", rb: "script",
  csv: "data", json: "data", log: "data", xml: "data", yaml: "data", yml: "data", sql: "data", tsv: "data",
  bak: "backup", orig: "backup", patch: "backup", diff: "backup",
};

export function scratchKind(path: string): ScratchKind {
  // A copy of a repository or anything inside a folder named like a backup
  if (/(^|\/)[^/]*(backup|\.git)(\/|$)/i.test(path)) return "backup";
  const name = baseName(path);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return KIND_BY_EXT[ext] ?? "other";
}

/** Days per kind when nobody chose others; the same as `EXPIRY_DAYS` in `scratch.rs`. 0: never. */
const EXPIRY_DAYS: Record<ScratchKind, number> = { draft: 30, image: 7, script: 7, data: 7, backup: 7, other: 14 };

/** The machine setting `scratchExpiry` (U8.5). */
export interface Expiry {
  on: boolean;
  days: Record<ScratchKind, number>;
}

const expiry = store<Expiry>({ on: true, days: { ...EXPIRY_DAYS } });
followMachine((m) => {
  const v = (m.scratchExpiry ?? {}) as Partial<{ on: boolean; days: Partial<Record<ScratchKind, number>> }>;
  expiry.set({ on: v.on !== false, days: { ...EXPIRY_DAYS, ...(v.days ?? {}) } });
});

/** The expiry rules of this machine, and a way to change them. */
export function useExpiry(): [Expiry, (next: Expiry) => void] {
  return [expiry.use(), (next) => void setMachineSetting("scratchExpiry", next)];
}


/** Kept from expiry: the path itself or a folder above it is marked kept. */
export const isKept = (path: string, kept: string[]) => kept.some((k) => path === k || path.startsWith(`${k}/`));

/** What is kept from expiry in the project shown, and a way to keep or let go (one source for the Workbench). */
export const KeptContext = createContext<{ kept: string[]; keep: (path: string, on: boolean) => void }>({ kept: [], keep: () => {} });

