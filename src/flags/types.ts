// The shapes everything in `src/flags/` shares. How the parts fit: docs/PRUEFREGELN.md.

import type { Change, Guide, GuideRole } from "../backend";
import type { DiffLine, FileDiff, Hunk } from "../diff";
import type { FlagKind } from "./kinds.ts";

export type FlagWeight = "check" | "beyond" | "tidy";

export interface Flag {
  kind: FlagKind;
  weight: FlagWeight;
  /** Which rule found it (`Rule.id`) */
  rule: string;
  /** Repository-relative; a folder ends in `/` */
  path: string;
  /** Where to look: the new side's line, or the old side's for what was removed */
  line?: number;
  /** The line as it reads, shortened; a secret's value masked */
  snippet?: string;
  /** How often in this file (the first is shown) */
  count: number;
  /** A heading, "14 → 30", a link target, a number of lines; parts split by `\u0000` */
  detail?: string;
  /** The line is on the old side: it was removed */
  removed?: boolean;
  /** Words of its own instead of the kind's: for rules the user writes (not translated) */
  text?: KindText;
}

/** What a kind of flag says: in English, the reason and why go through `t()`, the question goes to the AI as it is. */
export interface KindText {
  reason: string;
  why: string;
  ask: string;
}

export interface FlagInput {
  changes: Change[];
  files: FileDiff[];
  /** Folders that existed before and do not now (repository-relative) */
  goneDirs: string[];
  /** The project's guide files, repository-relative */
  guides: Guide[];
}

export interface FlagOptions {
  /** Rule ids switched off */
  off?: ReadonlySet<string>;
}

export interface FlagResult {
  flags: Flag[];
  /** Changed files without any flag */
  clean: number;
  /** Extensions of changed code files for which no language pack has rules */
  noRules: string[];
}

/** Where a flag points and what it shows; `separate` keeps flags with another detail apart instead of counting them. */
export interface EmitOptions {
  at?: DiffLine | number;
  snippet?: string;
  detail?: string;
  separate?: boolean;
  text?: KindText;
}

export type Emit = (kind: FlagKind, path: string, options?: EmitOptions) => void;

/** What every rule may ask of the whole patch. */
export interface PatchContext {
  input: FlagInput;
  /** Deleted folders, each ending in `/` */
  gone: string[];
  /** The deleted folder a path lies in */
  goneDir: (path: string) => string | undefined;
  /** Paths that no longer exist: deleted, or the old name of a move */
  vanished: ReadonlySet<string>;
  roleOf: (path: string) => GuideRole | undefined;
}

/** One file of the diff, with what rules keep asking worked out once. */
export interface FileContext {
  patch: PatchContext;
  file: FileDiff;
  path: string;
  /** Lower case, without the dot; "" without one */
  ext: string;
  language: LanguagePack | undefined;
  role: GuideRole | undefined;
  /** A planning file (tasks, ideas, roadmap): its entries come and go by design */
  planFile: boolean;
  isTest: boolean;
  /** Prints on purpose: tools, scripts, examples */
  printsOnPurpose: boolean;
  lines: DiffLine[];
  adds: DiffLine[];
  dels: DiffLine[];
  hunks: Hunk[];
}

/**
 * A rule. `patch` runs once per diff (for what has no diff of its own: a deleted folder, a mode
 * change), `file` once per file with a diff that is not deleted, binary or generated.
 */
export interface Rule {
  /** Stable: options and, later, the settings switch rules off by it */
  id: string;
  /** 1 needs no language, 2 belongs to a kind of file */
  layer: 1 | 2;
  /** One line for docs/PRUEFREGELN.md and "what is checked" */
  about: string;
  patch?: (p: PatchContext, emit: Emit) => void;
  file?: (f: FileContext, emit: Emit) => void;
}

/** A pattern on a line, the same shape for language packs and (later) the user's own rules. */
export interface LinePattern {
  kind: FlagKind;
  pattern: RegExp;
  /** Not in such a file (e.g. debug output in tests and tools) */
  skip?: (f: FileContext) => boolean;
}

/** Everything CodeDeck knows about one programming language: data only, the engine is `rules/lines.ts`. */
export interface LanguagePack {
  id: string;
  name: string;
  extensions: string[];
  /** Patterns on added lines */
  added: LinePattern[];
  /** A test case, counted on both sides: fewer afterwards means tests were removed */
  testCase?: RegExp;
  /** A line comment holding code, for commented-out code (three in a row) */
  commentedCode?: RegExp;
  /** A to-do in a comment */
  todo?: RegExp;
}
