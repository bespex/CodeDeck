// Finishing a session (FinishDialog): what "Finish" does, and the way through the closing turn (user,
// 2026-12-19): the session tidies up and proposes the commit message, then CodeDeck does what was ticked on
// its own, while the dialog is closed. Kept here, outside the dialog, so that it goes on after it closed;
// `FinishingHost` in the deck watches it, `FinishingLine` shows it at the card and in the side panel.

import { gitAction, scratchTrash, stopSession, type RepoStatus } from "./backend";
import { commitSteps } from "./git";
import { store } from "./store";

/** What the session is asked in its closing turn; it goes to the AI, so it is not translated. */
export const FINISH_ASK = `We are finishing this session. Before it ends, please leave the work in order:
- Bring the project's plan up to date (TODO, roadmap, if the project has them): tick off what is done, add what we found that is still open.
- Note in the project's documentation what a later session has to know from this one, where the project keeps such notes.
- Do not delete anything in .scratch/ yourself. Instead list what there was only throwaway for this session (scripts, test data, outputs and downloads, also what your commands produced, also inside a draft's folder) in a fenced block marked trash, one path relative to the project per line, starting with .scratch/. Leave drafts and anything I should look at off the list. CodeDeck moves what is listed to the trash.
- Do not commit. Propose a commit message for everything uncommitted instead, in a fenced block marked commit. The two blocks:

\`\`\`trash
.scratch/<path>
\`\`\`

\`\`\`commit
<subject line>

<body, if needed>
\`\`\`

Answer briefly with what you did, then the two blocks.`;

/** Whether a turn is the closing turn: its prompt ends with the user's language, which may have changed since. */
export const isFinishAsk = (prompt: string) => prompt.trim().startsWith(FINISH_ASK.trim());

/** The closing turn for a session CodeDeck does not lead (copied, pasted by hand): CodeDeck cannot read its answer,
 *  so the session removes its throwaway files itself (review, 2026-12-19). Also untranslated. */
export const FINISH_ASK_BY_HAND = FINISH_ASK.replace(
  /- Do not delete anything in \.scratch\/ yourself\.[^\n]*\n/,
  "- Delete what in .scratch/ was only throwaway for this session (scripts, test data, outputs and downloads, also what your commands produced, also inside a draft's folder); keep drafts and anything I should look at.\n",
)
  .replace(/\n```trash\n\.scratch\/<path>\n```\n/, "")
  .replace(". The two blocks:", ":")
  .replace("then the two blocks.", "then the commit message.");

/** The commit message the session proposed in its closing turn, from a block marked `commit`. */
export function proposedMessage(answer: string | null): string | null {
  const found = answer?.match(/```commit[^\n]*\n([\s\S]*?)```/);
  return found ? found[1].trim() || null : null;
}

/** CodeDeck's own folders in `.scratch/`: never throwaway, whatever an answer says. */
const OWN = [".scratch/prompts", ".scratch/handovers"];

/** The throwaway files the session named in its closing turn (a block marked `trash`): only paths inside
 *  `.scratch/`, never its own folders nor the folder itself, nothing that climbs out with `..`. */
export function namedTrash(answer: string | null, root: string): string[] {
  const block = answer?.match(/```trash[^\n]*\n([\s\S]*?)```/)?.[1] ?? "";
  const paths = block
    .split("\n")
    .map((line) => line.trim().replace(/^[-*]\s+/, "").replace(/^`|`$/g, ""))
    .map((path) => (root && path.startsWith(root + "/") ? path.slice(root.length + 1) : path))
    // As the backend will resolve it: `.` and empty parts gone, so `.scratch//prompts` is `.scratch/prompts`
    .filter((path) => !path.split("/").includes(".."))
    .map((path) => path.split("/").filter((part) => part !== "" && part !== ".").join("/"))
    .filter((path) => path.startsWith(".scratch/") && !OWN.some((own) => path === own || path.startsWith(own + "/")));
  return [...new Set(paths)];
}

/** Of the paths an answer named, those CodeDeck may move: never what is pinned (kept), nor what another session
 *  wrote (review, 2026-12-19: the answer is the AI's, and nothing in the panel listed them). */
export function mayTrash(paths: string[], session: string, sessions: { id: string; touched: { path: string }[] }[], kept: string[]): string[] {
  const pinned = (path: string) => kept.some((k) => path === k || path.startsWith(`${k}/`) || k.startsWith(`${path}/`));
  const foreign = (path: string) => sessions.some((s) => s.id !== session && s.touched.some((x) => x.path === path || x.path.startsWith(`${path}/`)));
  return paths.filter((path) => !pinned(path) && !foreign(path));
}

/** What is ticked in the panel. */
export interface FinishTicks {
  commit: boolean;
  trashLoose: boolean;
  trashDrafts: boolean;
  end: boolean;
}

/** A session being finished after its closing turn. */
export interface Finishing extends FinishTicks {
  session: string;
  root: string;
  /** How many turns it had when the closing turn was asked: the closing turn is one after these */
  from: number;
  /** `closing`: its closing turn runs; `doing`: the turn is done, the work waits a moment; `running`: the work runs
   *  (watched by nobody, so that nothing starts it twice); `stopped`: it held, `why` says why; `done`: finished,
   *  `done` says what happened */
  stage: "closing" | "doing" | "running" | "stopped" | "done";
  why?: string;
  done?: { committed: string[]; trashed: string[]; missing: string[]; ended: boolean };
}

const all = store<Record<string, Finishing>>({});

export const useFinishings = () => all.use();
export const useFinishing = (session: string): Finishing | null => all.use()[session] ?? null;

export function setFinishing(f: Finishing) {
  all.set((was) => ({ ...was, [f.session]: f }));
}

/** Drops it only while it is still `entry`: a dialog opened from a stopped one must not drop what it started. */
export function dropFinishingIf(session: string, entry: Finishing) {
  if (all.get()[session] === entry) dropFinishing(session);
}

export function dropFinishing(session: string) {
  all.set((was) => {
    const { [session]: _gone, ...rest } = was;
    return rest;
  });
}

/** Does what is ticked, in the order the panel names it: commit (never a push), its files to the trash, end it.
 *  A file to go that is gone already (named twice, or inside a folder that went) is no failure: it is said. */
export async function finishNow(o: { session: string; root: string; repos: RepoStatus[]; message: string; trash: string[]; end: boolean }) {
  for (const repo of o.repos) {
    for (const args of commitSteps(repo, o.message)) {
      const result = await gitAction(repo.path, args);
      if (!result.ok) throw new Error(`${repo.name}: ${result.output}`);
    }
  }
  const trashed: string[] = [];
  const missing: string[] = [];
  for (const path of o.trash) {
    if (trashed.some((t) => path.startsWith(t + "/"))) continue;
    // The trash goes by the window's project: with `root` the backend refuses once it shows another one
    await scratchTrash([path], o.root).then(
      () => trashed.push(path),
      () => missing.push(path),
    );
  }
  if (o.end) await stopSession(o.root, o.session, false);
  return { committed: o.repos.map((r) => r.name), trashed, missing, ended: o.end };
}
