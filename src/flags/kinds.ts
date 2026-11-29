// The catalog of kinds of flags: weight and words, in the order they are listed within a weight.
// A new kind is one entry here (plus its German words in src/i18n.de.ts and, if it wants one, an
// icon in LookCard.tsx; without, it gets a general one).

import type { FlagWeight, KindText } from "./types.ts";

type Entry = KindText & { weight: FlagWeight };

export const KINDS = {
  secret: { weight: "check", reason: "Looks like a secret", why: "A new line holds something that looks like an access key or password.", ask: "This line looks like it contains a secret. Is it real? If so, remove it and read it from the environment or a local config instead." },
  "test-off": { weight: "check", reason: "Test switched off", why: "A test no longer runs. Often the quickest way for an AI to get to green.", ask: "Why did you switch this test off? Make it pass instead of skipping it, or tell me why it has to be skipped." },
  "test-only": { weight: "check", reason: "Only this test runs", why: "Marked to run alone: the other tests are left out.", ask: "This test is marked to run alone, so the other tests no longer run. Was that intended?" },
  "tests-removed": { weight: "check", reason: "Tests removed", why: "There are fewer tests in this file than before.", ask: "Why were tests removed here? Restore them unless they are covered elsewhere, and tell me where." },
  "test-deleted": { weight: "check", reason: "Test file deleted", why: "A whole file of tests is gone.", ask: "Why did you delete this test file? Restore it unless its tests are covered elsewhere." },
  "check-off": { weight: "check", reason: "Check switched off", why: "The type checker or linter is told to look away here.", ask: "Why is the check switched off here? Fix the underlying problem instead, if you can." },
  "deleted-dir": { weight: "check", reason: "Folder deleted", why: "Only a snapshot or the last commit brings it back.", ask: "Why did you delete this folder? Was anything in it still needed?" },
  deleted: { weight: "check", reason: "File deleted", why: "Only a snapshot or the last commit brings it back.", ask: "Why did you delete this file? Was anything in it still needed?" },
  "section-gone": { weight: "check", reason: "Section removed", why: "A heading and what belonged to it are gone.", ask: "Why did you remove this section? Was its content moved elsewhere?" },
  decision: { weight: "check", reason: "Decision changed", why: "Lines of a recorded decision were removed or reworded.", ask: "You changed a recorded decision here. What changed, and did I agree to it?" },
  number: { weight: "check", reason: "Figure changed", why: "The same sentence with another number: easy to miss, often a fact.", ask: "You changed a figure here. Where does the new one come from?" },
  "plan-done": { weight: "check", reason: "Marked as done", why: "The AI ticked off a step or a stage in your plan.", ask: "You marked this as done. How did you check that it really is?" },
  ideas: { weight: "check", reason: "Written into the ideas", why: "Ideas are drafts: nothing in them is built without your go-ahead.", ask: "You wrote into the ideas file. Ideas are only built after I approve them: what did you add, and why?" },
  guide: { weight: "check", reason: "Instructions changed", why: "The AI wrote into its own instructions.", ask: "You changed the instructions file. What did you change, and why?" },
  rewritten: { weight: "check", reason: "Rewritten", why: "Most of the file was replaced: a diff hardly helps, read it anew.", ask: "You rewrote most of this file. What changed in substance?" },
  large: { weight: "check", reason: "Large change", why: "Many new lines in one file.", ask: "This is a large change. Summarise what it does and what I should review first." },
  dependency: { weight: "beyond", reason: "New dependency", why: "A package new to the project.", ask: "Why is this dependency needed? Could we do without it?" },
  build: { weight: "beyond", reason: "Build or CI changed", why: "Takes effect when building or pushing, not only here.", ask: "You changed the build or CI configuration. What does the change do?" },
  executable: { weight: "beyond", reason: "Now executable", why: "The file may now run as a program.", ask: "Why does this file need to be executable?" },
  "section-renamed": { weight: "beyond", reason: "Section renamed", why: "Links to the old heading lead nowhere now.", ask: "You renamed this section. Do links to it elsewhere still work?" },
  "dead-link": { weight: "beyond", reason: "Link leads nowhere", why: "It points at a file that was deleted or moved.", ask: "This link points to a file that no longer exists. Please fix it." },
  debug: { weight: "tidy", reason: "Debug output", why: "Looks like a print left over from trying something.", ask: "This looks like leftover debug output. Please remove it unless it is needed." },
  todo: { weight: "tidy", reason: "New TODO", why: "Something was left open.", ask: "You left a TODO here. What is still missing?" },
  placeholder: { weight: "tidy", reason: "Placeholder", why: "Still to be filled in.", ask: "This is still a placeholder. Please fill it in or tell me what is missing." },
  commented: { weight: "tidy", reason: "Commented-out code", why: "Code switched off as a comment instead of removed.", ask: "Please remove the commented-out code unless there is a reason to keep it." },
  suppress: { weight: "tidy", reason: "Warning suppressed", why: "A compiler warning is told to stay quiet.", ask: "Why is this warning suppressed? Fix the cause if you can." },
  /** Found by a rule the user wrote: its words come with the flag (`Flag.text`) */
  custom: { weight: "check", reason: "Your rule", why: "A rule of your own matched.", ask: "Please explain this change." },
} as const satisfies Record<string, Entry>;

export type FlagKind = keyof typeof KINDS;

export const WEIGHTS: FlagWeight[] = ["check", "beyond", "tidy"];

const ORDER = Object.keys(KINDS);
export const kindOrder = (kind: FlagKind) => ORDER.indexOf(kind);

/** The words of a flag: its own (a user's rule) or its kind's. */
export const textOf = (flag: { kind: FlagKind; text?: KindText }): KindText => flag.text ?? KINDS[flag.kind];
