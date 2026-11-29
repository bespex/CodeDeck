// The registry: every rule, in the order it runs (the order of the list shown is the catalog's,
// `kinds.ts`). A new rule is a `Rule` in one of the files here and one line below.

import type { Rule } from "../types.ts";
import { build, deleted, executable, large, rewritten } from "./files.ts";
import { dependencies } from "./manifests.ts";
import { secrets } from "./secrets.ts";
import { guides } from "./guides.ts";
import { commentedCode, languagePatterns, testsRemoved } from "./lines.ts";
import { deadLinks, decisions, figures, proseMarks, sections } from "./prose.ts";

export const RULES: Rule[] = [
  // Layer 1: no language needed
  deleted,
  executable,
  large,
  rewritten,
  build,
  dependencies,
  secrets,
  guides,
  // Layer 2: per kind of file
  languagePatterns,
  commentedCode,
  testsRemoved,
  sections,
  proseMarks,
  decisions,
  deadLinks,
  figures,
];
